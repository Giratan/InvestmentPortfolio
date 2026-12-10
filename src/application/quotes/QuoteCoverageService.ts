import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import type { PrivateHistoricalQuoteRepository } from "../ports/PrivateHistoricalQuoteRepository.js";
import { QuoteAssetNotFoundError } from "./QuoteErrors.js";
import { InvalidHistoricalQuoteError } from "./QuoteErrors.js";
import type { HistoricalQuoteCoverageEntry } from "./QuoteTypes.js";

const minimumAnalysisTradingDays = 253;

export interface QuoteCoverageRange {
  assetId: string;
  userId: string;
  from: string;
  through: string;
}

export interface QuoteCoverageSourceSummary {
  sourceId: string;
  code: string;
  type: "ADMIN_IMPORT" | "PROVIDER" | "USER_UPLOAD";
  quoteCount: number;
}

export interface QuoteCoverageResult {
  assetId: string;
  from: string;
  through: string;
  shared: {
    coveredDates: string[];
    bySource: QuoteCoverageSourceSummary[];
    firstDate: string | null;
    lastDate: string | null;
  };
  private: {
    coveredDates: string[];
    quoteCount: number;
  };
  effectiveDateCount: number;
  analysisReady: boolean;
}

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export class QuoteCoverageService {
  constructor(
    private readonly catalog: CatalogRepository,
    private readonly quotes: HistoricalQuoteRepository,
    private readonly privateQuotes: PrivateHistoricalQuoteRepository
  ) {}

  async getCoverage(range: QuoteCoverageRange): Promise<QuoteCoverageResult> {
    if (
      !range.assetId ||
      !isValidDate(range.from) ||
      !isValidDate(range.through) ||
      range.from > range.through
    ) {
      throw new InvalidHistoricalQuoteError();
    }

    const asset = await this.catalog.findAssetById(range.assetId);
    if (!asset) {
      throw new QuoteAssetNotFoundError();
    }

    const [sharedEntries, privateDates] = await Promise.all([
      this.quotes.listCoverageForAsset(range.assetId, range.from, range.through),
      this.privateQuotes.listCoverageForUserAsset(
        range.userId,
        range.assetId,
        range.from,
        range.through
      )
    ]);

    return buildCoverage(range.assetId, range.from, range.through, sharedEntries, privateDates);
  }
}

export function buildCoverage(
  assetId: string,
  from: string,
  through: string,
  sharedEntries: readonly HistoricalQuoteCoverageEntry[],
  privateDates: readonly string[]
): QuoteCoverageResult {
  const sharedDates = [...new Set(sharedEntries.map((entry) => entry.tradeDate))].sort();
  const privateSorted = [...new Set(privateDates)].sort();
  const bySourceMap = new Map<string, QuoteCoverageSourceSummary>();
  for (const entry of sharedEntries) {
    const key = entry.sourceId;
    const existing = bySourceMap.get(key);
    if (existing) {
      existing.quoteCount += 1;
    } else {
      bySourceMap.set(key, {
        sourceId: entry.sourceId,
        code: entry.sourceCode,
        type: entry.sourceType,
        quoteCount: 1
      });
    }
  }
  const effectiveDates = new Set([...sharedDates, ...privateSorted]);

  return {
    assetId,
    from,
    through,
    shared: {
      coveredDates: sharedDates,
      bySource: [...bySourceMap.values()].sort((left, right) =>
        left.code.localeCompare(right.code)
      ),
      firstDate: sharedDates[0] ?? null,
      lastDate: sharedDates.at(-1) ?? null
    },
    private: {
      coveredDates: privateSorted,
      quoteCount: privateSorted.length
    },
    effectiveDateCount: effectiveDates.size,
    analysisReady: effectiveDates.size >= minimumAnalysisTradingDays
  };
}
