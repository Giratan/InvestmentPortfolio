import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import { InvalidHistoricalQuoteError } from "./QuoteErrors.js";
import { validateHistoricalQuoteInput } from "./QuoteValidation.js";
import type {
  HistoricalQuoteInput,
  HistoricalQuoteRange,
  HistoricalQuoteView
} from "./QuoteTypes.js";

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export class QuoteService {
  constructor(private readonly quotes: HistoricalQuoteRepository) {}

  async importQuotes(
    assetId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]> {
    if (quotes.length < 1 || quotes.length > 500) {
      throw new InvalidHistoricalQuoteError();
    }

    const dates = new Set<string>();
    for (const quote of quotes) {
      validateHistoricalQuoteInput(quote);
      if (dates.has(quote.tradeDate)) {
        throw new InvalidHistoricalQuoteError();
      }
      dates.add(quote.tradeDate);
    }

    return this.quotes.upsertForAsset(assetId, quotes);
  }

  getHistoricalQuotesForAnalysis(
    range: HistoricalQuoteRange
  ): Promise<readonly HistoricalQuoteView[]> {
    if (
      !range.assetId ||
      !isValidDate(range.from) ||
      !isValidDate(range.through) ||
      range.from > range.through
    ) {
      throw new InvalidHistoricalQuoteError();
    }

    return this.quotes.listForAsset(range);
  }
}
