import type { MarketDataProviderView } from "../marketData/MarketDataTypes.js";

export interface MarketDataQuery {
  ticker: string;
  currencyCode: string;
  from: string;
  through: string;
}

export interface MarketDataQuote {
  tradeDate: string;
  openPrice: string;
  closePrice: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
}

export interface MarketDataProvider {
  getHistoricalQuotes(
    provider: MarketDataProviderView,
    query: MarketDataQuery
  ): Promise<readonly MarketDataQuote[]>;
}
