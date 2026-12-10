import type {
  HistoricalQuoteCoverageEntry,
  HistoricalQuoteInput,
  HistoricalQuoteRange,
  HistoricalQuoteView,
  LatestQuoteView
} from "../quotes/QuoteTypes.js";

export interface HistoricalQuoteRepository {
  upsertForAsset(
    assetId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]>;
  upsertForAssetWithSource(
    assetId: string,
    sourceId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]>;
  listForAsset(range: HistoricalQuoteRange): Promise<readonly HistoricalQuoteView[]>;
  listForAssets(
    assetIds: readonly string[],
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteView[]>;
  listCoverageForAsset(
    assetId: string,
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteCoverageEntry[]>;
  listLatestForAssets(
    assetIds: readonly string[]
  ): Promise<readonly LatestQuoteView[]>;
}
