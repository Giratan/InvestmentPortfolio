import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import type { MarketDataProvider } from "../ports/MarketDataProvider.js";
import type { MarketDataProviderRepository } from "../ports/MarketDataProviderRepository.js";
import { QuoteAssetNotFoundError } from "../quotes/QuoteErrors.js";
import { validateHistoricalQuoteInput } from "../quotes/QuoteValidation.js";
import { InvalidHistoricalQuoteError } from "../quotes/QuoteErrors.js";
import type { HistoricalQuoteInput } from "../quotes/QuoteTypes.js";
import { MarketDataFetchError } from "./MarketDataFetchError.js";
import {
  InvalidMarketDataProviderError
} from "./MarketDataErrors.js";
import type { MarketDataProviderView } from "./MarketDataTypes.js";

const maximumRangeDays = 3_660;
const maximumQuotesPerProvider = 5_000;

export type QuoteFetchPeriod = "1Y" | "3Y" | "5Y" | "MAX";

export interface ProviderQuoteFetchInput {
  assetId: string;
  period?: QuoteFetchPeriod;
  from?: string;
  through?: string;
}

export interface ProviderQuoteFetchSourceResult {
  sourceId: string;
  code: string;
  status: "imported" | "empty" | "error";
  importedCount: number;
  errorCode: string | null;
}

export interface ProviderQuoteFetchResult {
  assetId: string;
  from: string;
  through: string;
  sources: ProviderQuoteFetchSourceResult[];
  totalImported: number;
}

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function resolveRange(
  input: ProviderQuoteFetchInput,
  now: Date
): { from: string; through: string } {
  const through = input.through ?? now.toISOString().slice(0, 10);
  if (!isValidDate(through) || through > now.toISOString().slice(0, 10)) {
    throw new InvalidHistoricalQuoteError();
  }

  let from: string;
  if (input.from) {
    from = input.from;
  } else {
    const years = input.period === "1Y" ? 1
      : input.period === "3Y" ? 3
      : input.period === "5Y" ? 5
      : input.period === "MAX" ? null
      : undefined;
    if (years === undefined) {
      throw new InvalidHistoricalQuoteError();
    }
    from = years === null
      ? "2000-01-01"
      : new Date(Date.UTC(
          Number(through.slice(0, 4)) - years,
          Number(through.slice(5, 7)) - 1,
          Number(through.slice(8, 10))
        )).toISOString().slice(0, 10);
  }

  if (
    !isValidDate(from) ||
    from > through ||
    (Date.parse(`${through}T00:00:00.000Z`) -
      Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000 > maximumRangeDays
  ) {
    throw new InvalidHistoricalQuoteError();
  }
  return { from, through };
}

function normalizeProviderQuotes(
  quotes: readonly { tradeDate: string }[],
  from: string,
  through: string
): readonly HistoricalQuoteInput[] {
  if (quotes.length > maximumQuotesPerProvider) {
    throw new InvalidHistoricalQuoteError();
  }
  const dates = new Set<string>();
  for (const quote of quotes) {
    validateHistoricalQuoteInput(quote as HistoricalQuoteInput);
    if (quote.tradeDate < from || quote.tradeDate > through || dates.has(quote.tradeDate)) {
      throw new InvalidHistoricalQuoteError();
    }
    dates.add(quote.tradeDate);
  }
  return quotes as readonly HistoricalQuoteInput[];
}

export class ProviderQuoteFetchService {
  constructor(
    private readonly providers: MarketDataProviderRepository,
    private readonly marketDataProvider: MarketDataProvider,
    private readonly catalog: CatalogRepository,
    private readonly quotes: HistoricalQuoteRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async fetchForAsset(
    input: ProviderQuoteFetchInput
  ): Promise<ProviderQuoteFetchResult> {
    const { from, through } = resolveRange(input, this.now());
    const asset = await this.catalog.findAssetById(input.assetId);
    if (!asset) {
      throw new QuoteAssetNotFoundError();
    }

    const candidates = (await this.providers.listProviders())
      .filter((provider): provider is MarketDataProviderView & {
        mappingProfile: NonNullable<MarketDataProviderView["mappingProfile"]>;
      } =>
        provider.isEnabled && provider.mappingProfile?.historicalQuoteMapping != null
      );
    if (candidates.length === 0) {
      throw new InvalidMarketDataProviderError();
    }

    const sources: ProviderQuoteFetchSourceResult[] = [];
    let totalImported = 0;
    for (const provider of candidates) {
      const result = await this.fetchFromProvider(
        provider,
        input.assetId,
        asset.ticker,
        asset.currency.code,
        from,
        through
      );
      sources.push(result);
      totalImported += result.importedCount;
    }

    return { assetId: input.assetId, from, through, sources, totalImported };
  }

  private async fetchFromProvider(
    provider: MarketDataProviderView,
    assetId: string,
    ticker: string,
    currencyCode: string,
    from: string,
    through: string
  ): Promise<ProviderQuoteFetchSourceResult> {
    const base = { sourceId: provider.id, code: provider.code };
    let fetched: readonly { tradeDate: string }[];
    try {
      fetched = await this.marketDataProvider.getHistoricalQuotes(provider, {
        ticker,
        currencyCode,
        from,
        through
      });
    } catch (error) {
      return {
        ...base,
        status: "error",
        importedCount: 0,
        errorCode: error instanceof MarketDataFetchError ? error.code : "UNKNOWN"
      };
    }

    if (fetched.length === 0) {
      return { ...base, status: "empty", importedCount: 0, errorCode: null };
    }

    try {
      const normalized = normalizeProviderQuotes(fetched, from, through);
      const saved = await this.quotes.upsertForAssetWithSource(
        assetId,
        provider.id,
        normalized
      );
      return { ...base, status: "imported", importedCount: saved.length, errorCode: null };
    } catch (error) {
      return {
        ...base,
        status: "error",
        importedCount: 0,
        errorCode: error instanceof InvalidHistoricalQuoteError
          ? "INVALID_DATA"
          : "PERSISTENCE_ERROR"
      };
    }
  }
}
