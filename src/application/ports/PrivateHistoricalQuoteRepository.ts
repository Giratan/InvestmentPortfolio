import type {
  HistoricalQuoteInput,
  HistoricalQuoteView,
  LatestQuoteView
} from "../quotes/QuoteTypes.js";

export interface PrivateHistoricalQuoteRepository {
  upsertForUserAsset(
    userId: string,
    assetId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]>;
  listForUserAssets(
    userId: string,
    assetIds: readonly string[],
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteView[]>;
  listCoverageForUserAsset(
    userId: string,
    assetId: string,
    from: string,
    through: string
  ): Promise<readonly string[]>;
  listLatestForUserAssets(
    userId: string,
    assetIds: readonly string[]
  ): Promise<readonly LatestQuoteView[]>;
}
