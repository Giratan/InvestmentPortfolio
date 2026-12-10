import type { MarketDataPollingRepository } from "../ports/MarketDataPollingRepository.js";
import type { RealtimeMarketDataFetcher } from "../ports/RealtimeMarketDataFetcher.js";
import { MarketDataFetchError } from "./MarketDataFetchError.js";
import {
  isRealtimeQuoteMappingProfile,
  type ActiveMarketAsset,
  type JsonPathSegment,
  type MarketDataPollErrorCode,
  type MarketDataProviderView,
  type RealtimeQuoteObservation
} from "./MarketDataTypes.js";

const maximumAssetsPerCycle = 1_000;
const maximumQuotesPerAsset = 100;
const maximumQuotesPerCycle = 5_000;
const maximumFutureClockSkewMilliseconds = 5 * 60 * 1000;
const pricePattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/;
const decimalScale = 100_000_000n;

class PollingDataError extends Error {
  constructor(readonly code: MarketDataPollErrorCode) {
    super(code);
    this.name = "PollingDataError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPath(value: unknown, path: readonly JsonPathSegment[]): unknown {
  let current = value;
  for (const segment of path) {
    if (typeof segment === "number") {
      if (!Array.isArray(current) || segment >= current.length) {
        return undefined;
      }
      current = current[segment];
      continue;
    }

    if (!isRecord(current) || !Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function parseObservedAt(value: unknown, now: Date): Date {
  let timestamp: number;
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  ) {
    timestamp = Date.parse(value);
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    timestamp = value >= 100_000_000_000 ? value : value * 1000;
  } else if (
    typeof value === "string" &&
    /^\d{10}(?:\d{3})?$/.test(value)
  ) {
    const epoch = Number(value);
    timestamp = epoch >= 100_000_000_000 ? epoch : epoch * 1000;
  } else {
    throw new PollingDataError("INVALID_RESPONSE");
  }

  const parsed = new Date(timestamp);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.getTime() < Date.UTC(2000, 0, 1) ||
    parsed.getTime() > now.getTime() + maximumFutureClockSkewMilliseconds
  ) {
    throw new PollingDataError("INVALID_RESPONSE");
  }
  return parsed;
}

function parsePrice(value: unknown, allowZero: boolean): string {
  const decimal = typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : typeof value === "string"
      ? value.trim()
      : "";
  if (!pricePattern.test(decimal)) {
    throw new PollingDataError("INVALID_RESPONSE");
  }

  if (!allowZero && toScaledPrice(decimal) === 0n) {
    throw new PollingDataError("INVALID_RESPONSE");
  }
  return decimal;
}

function toScaledPrice(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * decimalScale + BigInt(fraction.padEnd(8, "0"));
}

function recordsForAsset(
  payload: unknown,
  profile: NonNullable<MarketDataProviderView["mappingProfile"]>
): readonly Record<string, unknown>[] {
  const value = readPath(payload, profile.recordPath);
  const records = Array.isArray(value) ? value : [value];
  if (
    records.length < 1 ||
    records.length > maximumQuotesPerAsset ||
    !records.every(isRecord)
  ) {
    throw new PollingDataError("INVALID_RESPONSE");
  }
  return records;
}

function normalizeAssetResponse(
  asset: ActiveMarketAsset,
  payload: unknown,
  provider: MarketDataProviderView,
  now: Date
): RealtimeQuoteObservation[] {
  const profile = provider.mappingProfile;
  if (!profile || !isRealtimeQuoteMappingProfile(profile)) {
    throw new PollingDataError("CONFIGURATION_ERROR");
  }

  const records = recordsForAsset(payload, profile);
  const observations = records.map((record): RealtimeQuoteObservation => {
    const observedAt = parseObservedAt(readPath(record, profile.observedAtPath), now);
    const lastPrice = parsePrice(readPath(record, profile.lastPricePath), false);
    const bidValue = profile.bidPricePath
      ? readPath(record, profile.bidPricePath)
      : undefined;
    const askValue = profile.askPricePath
      ? readPath(record, profile.askPricePath)
      : undefined;
    const bidPrice = bidValue === undefined || bidValue === null
      ? undefined
      : parsePrice(bidValue, false);
    const askPrice = askValue === undefined || askValue === null
      ? undefined
      : parsePrice(askValue, false);

    if (bidPrice && askPrice) {
      if (toScaledPrice(bidPrice) > toScaledPrice(askPrice)) {
        throw new PollingDataError("INVALID_RESPONSE");
      }
    }

    return {
      assetId: asset.id,
      observedAt,
      lastPrice,
      ...(bidPrice ? { bidPrice } : {}),
      ...(askPrice ? { askPrice } : {})
    };
  });

  const observedTimestamps = new Set(observations.map(({ observedAt }) =>
    observedAt.toISOString()
  ));
  if (observedTimestamps.size !== observations.length) {
    throw new PollingDataError("INVALID_RESPONSE");
  }
  return observations;
}

function getErrorCode(error: unknown): MarketDataPollErrorCode {
  if (error instanceof PollingDataError) {
    return error.code;
  }
  if (error instanceof MarketDataFetchError) {
    return error.code;
  }
  return "PERSISTENCE_ERROR";
}

export class MarketDataPollingService {
  constructor(
    private readonly pollingRepository: MarketDataPollingRepository,
    private readonly fetcher: RealtimeMarketDataFetcher,
    private readonly now: () => Date = () => new Date()
  ) {}

  async runDueProviders(): Promise<void> {
    const startedAt = this.now();
    const providers = await this.pollingRepository.claimDueProviders(startedAt);
    for (const provider of providers) {
      await this.pollProvider(provider);
    }
  }

  private async pollProvider(provider: MarketDataProviderView): Promise<void> {
    const observations: RealtimeQuoteObservation[] = [];
    let errorCode: MarketDataPollErrorCode | null = null;

    try {
      if (!provider.mappingProfile || !isRealtimeQuoteMappingProfile(provider.mappingProfile)) {
        throw new PollingDataError("CONFIGURATION_ERROR");
      }
      if (
        provider.authType !== "NONE" &&
        (!provider.credentialEnvKey || !process.env[provider.credentialEnvKey]?.trim())
      ) {
        throw new PollingDataError("CONFIGURATION_ERROR");
      }

      const assets = await this.pollingRepository.listActiveAssets(maximumAssetsPerCycle + 1);
      if (assets.length > maximumAssetsPerCycle) {
        throw new PollingDataError("ASSET_LIMIT_EXCEEDED");
      }
      observations.push(...await this.fetchAssetObservations(provider, assets));
    } catch (error) {
      errorCode = getErrorCode(error);
    }

    try {
      await this.pollingRepository.finishProviderPoll(
        provider.id,
        provider.updatedAt,
        errorCode === null ? observations : [],
        errorCode,
        this.now()
      );
    } catch (error) {
      try {
        await this.pollingRepository.finishProviderPoll(
          provider.id,
          provider.updatedAt,
          [],
          "PERSISTENCE_ERROR",
          this.now()
        );
      } catch (statusError) {
        throw new AggregateError(
          [error, statusError],
          "Provider polling results and error status could not be persisted."
        );
      }
    }
  }

  private async fetchAssetObservations(
    provider: MarketDataProviderView,
    assets: readonly ActiveMarketAsset[]
  ): Promise<RealtimeQuoteObservation[]> {
    const results: Array<readonly RealtimeQuoteObservation[] | undefined> =
      new Array(assets.length);
    const errors: unknown[] = [];
    let nextIndex = 0;
    let totalObservations = 0;
    const workerCount = Math.min(5, assets.length);

    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (errors.length === 0) {
        const index = nextIndex++;
        if (index >= assets.length) {
          return;
        }
        try {
          const asset = assets[index]!;
          const payload = await this.fetcher.fetch(provider, asset.ticker);
          const observations = normalizeAssetResponse(asset, payload, provider, this.now());
          totalObservations += observations.length;
          if (totalObservations > maximumQuotesPerCycle) {
            throw new PollingDataError("INVALID_RESPONSE");
          }
          results[index] = observations;
        } catch (error) {
          errors.push(error);
        }
      }
    }));

    if (errors.length > 0) {
      throw errors[0];
    }
    return results.flatMap((result) => result ?? []);
  }
}
