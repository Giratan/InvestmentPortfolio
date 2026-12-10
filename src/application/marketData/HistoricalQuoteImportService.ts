import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import type { MarketDataProvider } from "../ports/MarketDataProvider.js";
import type { MarketDataProviderRepository } from "../ports/MarketDataProviderRepository.js";
import { QuoteAssetNotFoundError } from "../quotes/QuoteErrors.js";
import { validateHistoricalQuoteInput } from "../quotes/QuoteValidation.js";
import { InvalidHistoricalQuoteError } from "../quotes/QuoteErrors.js";
import {
  InvalidMarketDataProviderError,
  MarketDataProviderNotFoundError
} from "./MarketDataErrors.js";

const maximumRangeDays = 3_660;
const maximumQuotesPerImport = 5_000;

export interface HistoricalQuoteImportInput {
  assetId: string;
  from: string;
  through: string;
}

export interface HistoricalQuoteImportResult {
  assetId: string;
  sourceId: string;
  from: string;
  through: string;
  importedCount: number;
}

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export class HistoricalQuoteImportService {
  constructor(
    private readonly providers: MarketDataProviderRepository,
    private readonly marketDataProvider: MarketDataProvider,
    private readonly catalog: CatalogRepository,
    private readonly quotes: HistoricalQuoteRepository
  ) {}

  async importHistoricalQuotes(
    providerId: string,
    input: HistoricalQuoteImportInput
  ): Promise<HistoricalQuoteImportResult> {
    const provider = await this.providers.findProviderById(providerId);
    if (!provider) {
      throw new MarketDataProviderNotFoundError();
    }
    if (
      !provider.isEnabled ||
      !provider.mappingProfile?.historicalQuoteMapping
    ) {
      throw new InvalidMarketDataProviderError();
    }

    if (
      !isValidDate(input.from) ||
      !isValidDate(input.through) ||
      input.from > input.through ||
      (Date.parse(`${input.through}T00:00:00.000Z`) -
        Date.parse(`${input.from}T00:00:00.000Z`)) / 86_400_000 > maximumRangeDays
    ) {
      throw new InvalidHistoricalQuoteError();
    }

    const asset = await this.catalog.findAssetById(input.assetId);
    if (!asset) {
      throw new QuoteAssetNotFoundError();
    }

    const fetched = await this.marketDataProvider.getHistoricalQuotes(
      provider,
      {
        ticker: asset.ticker,
        currencyCode: asset.currency.code,
        from: input.from,
        through: input.through
      }
    );
    if (fetched.length > maximumQuotesPerImport) {
      throw new InvalidHistoricalQuoteError();
    }

    const dates = new Set<string>();
    for (const quote of fetched) {
      validateHistoricalQuoteInput(quote);
      if (
        quote.tradeDate < input.from ||
        quote.tradeDate > input.through ||
        dates.has(quote.tradeDate)
      ) {
        throw new InvalidHistoricalQuoteError();
      }
      dates.add(quote.tradeDate);
    }

    const saved = fetched.length === 0
      ? []
      : await this.quotes.upsertForAssetWithSource(
          input.assetId,
          provider.id,
          fetched
        );

    return {
      assetId: input.assetId,
      sourceId: provider.id,
      from: input.from,
      through: input.through,
      importedCount: saved.length
    };
  }
}
