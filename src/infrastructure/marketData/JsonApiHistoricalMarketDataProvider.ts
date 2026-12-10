import type { MarketDataProviderView } from "../../application/marketData/MarketDataTypes.js";
import { MarketDataFetchError } from "../../application/marketData/MarketDataFetchError.js";
import {
  isHistoricalQuoteMappingProfile,
  isRealtimeQuoteMappingProfile,
  type JsonPathSegment
} from "../../application/marketData/MarketDataTypes.js";
import type {
  MarketDataProvider,
  MarketDataQuery,
  MarketDataQuote
} from "../../application/ports/MarketDataProvider.js";
import {
  assertSafeMarketDataUrl,
  requestMarketDataJson
} from "./marketDataHttp.js";

const maximumRecordsPerRequest = 5_000;
const pricePattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/;
const volumePattern = /^(?:0|[1-9]\d{0,27})(?:\.\d{1,8})?$/;
const datePrefixPattern = /^\d{4}-\d{2}-\d{2}/;

type FetchJson = (
  provider: MarketDataProviderView,
  url: URL
) => Promise<unknown>;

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

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function parseTradeDate(value: unknown): string {
  let candidate: string;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (datePrefixPattern.test(trimmed)) {
      candidate = trimmed.slice(0, 10);
    } else {
      const parsed = Date.parse(trimmed);
      if (!Number.isFinite(parsed)) {
        throw new MarketDataFetchError("INVALID_RESPONSE");
      }
      candidate = new Date(parsed).toISOString().slice(0, 10);
    }
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    const epoch = value >= 100_000_000_000 ? value : value * 1000;
    candidate = new Date(epoch).toISOString().slice(0, 10);
  } else {
    throw new MarketDataFetchError("INVALID_RESPONSE");
  }

  if (!isValidDate(candidate)) {
    throw new MarketDataFetchError("INVALID_RESPONSE");
  }
  return candidate;
}

function parseDecimal(value: unknown, pattern: RegExp): string {
  const decimal = typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : typeof value === "string"
      ? value.trim()
      : "";
  if (!pattern.test(decimal)) {
    throw new MarketDataFetchError("INVALID_RESPONSE");
  }
  return decimal;
}

function createRequestUrl(
  provider: MarketDataProviderView,
  query: MarketDataQuery
): URL {
  const template = provider.endpointTemplate;
  if (!template.includes("{ticker}")) {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  const resolved = template
    .replaceAll("{ticker}", encodeURIComponent(query.ticker))
    .replaceAll("{from}", encodeURIComponent(query.from))
    .replaceAll("{through}", encodeURIComponent(query.through));
  if (/[{}]/.test(resolved)) {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  assertSafeMarketDataUrl(url);
  return url;
}

export class JsonApiHistoricalMarketDataProvider implements MarketDataProvider {
  constructor(private readonly fetchJson: FetchJson = requestMarketDataJson) {}

  async getHistoricalQuotes(
    provider: MarketDataProviderView,
    query: MarketDataQuery
  ): Promise<readonly MarketDataQuote[]> {
    const profile = provider.mappingProfile;
    if (
      !profile ||
      !isRealtimeQuoteMappingProfile(profile) ||
      !profile.historicalQuoteMapping ||
      !isHistoricalQuoteMappingProfile(profile.historicalQuoteMapping)
    ) {
      throw new MarketDataFetchError("CONFIGURATION_ERROR");
    }

    const url = createRequestUrl(provider, query);
    const payload = await this.fetchJson(provider, url);
    const recordsValue = readPath(payload, profile.recordPath);
    const records = Array.isArray(recordsValue) ? recordsValue : [recordsValue];
    if (
      records.length < 1 ||
      records.length > maximumRecordsPerRequest ||
      !records.every(isRecord)
    ) {
      throw new MarketDataFetchError("INVALID_RESPONSE");
    }

    const mapping = profile.historicalQuoteMapping;
    const quotes: MarketDataQuote[] = [];
    const seenDates = new Set<string>();
    for (const record of records) {
      const tradeDate = parseTradeDate(readPath(record, mapping.tradeDatePath));
      if (tradeDate < query.from || tradeDate > query.through) {
        continue;
      }
      if (seenDates.has(tradeDate)) {
        throw new MarketDataFetchError("INVALID_RESPONSE");
      }
      seenDates.add(tradeDate);
      quotes.push({
        tradeDate,
        openPrice: parseDecimal(readPath(record, mapping.openPricePath), pricePattern),
        closePrice: parseDecimal(readPath(record, mapping.closePricePath), pricePattern),
        highPrice: parseDecimal(readPath(record, mapping.highPricePath), pricePattern),
        lowPrice: parseDecimal(readPath(record, mapping.lowPricePath), pricePattern),
        volume: parseDecimal(readPath(record, mapping.volumePath), volumePattern)
      });
    }

    quotes.sort((left, right) => left.tradeDate.localeCompare(right.tradeDate));
    return quotes;
  }
}
