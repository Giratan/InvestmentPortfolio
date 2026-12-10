import type {
  ActiveMarketAsset,
  MarketDataPollErrorCode,
  MarketDataProviderView,
  RealtimeQuoteObservation
} from "../marketData/MarketDataTypes.js";

export interface MarketDataPollingRepository {
  claimDueProviders(now: Date): Promise<readonly MarketDataProviderView[]>;
  listActiveAssets(limit: number): Promise<readonly ActiveMarketAsset[]>;
  finishProviderPoll(
    providerId: string,
    expectedUpdatedAt: Date,
    observations: readonly RealtimeQuoteObservation[],
    errorCode: MarketDataPollErrorCode | null,
    completedAt: Date
  ): Promise<void>;
}
