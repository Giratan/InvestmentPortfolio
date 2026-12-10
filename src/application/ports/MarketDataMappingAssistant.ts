import type { MarketDataMappingSuggestion } from "../marketData/MarketDataTypes.js";

export interface MarketDataMappingAssistant {
  suggestRealtimeQuoteMapping(sample: unknown): Promise<MarketDataMappingSuggestion>;
}
