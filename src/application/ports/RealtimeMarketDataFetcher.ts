import type { MarketDataProviderView } from "../marketData/MarketDataTypes.js";

export interface RealtimeMarketDataFetcher {
  fetch(provider: MarketDataProviderView, ticker: string): Promise<unknown>;
}
