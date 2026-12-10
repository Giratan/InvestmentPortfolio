import type {
  CreateMarketDataProviderInput,
  MarketDataProviderView,
  UpdateMarketDataProviderInput
} from "../marketData/MarketDataTypes.js";

export interface MarketDataProviderRepository {
  createProvider(input: CreateMarketDataProviderInput): Promise<MarketDataProviderView>;
  listProviders(): Promise<readonly MarketDataProviderView[]>;
  findProviderById(id: string): Promise<MarketDataProviderView | null>;
  updateProvider(
    id: string,
    input: UpdateMarketDataProviderInput
  ): Promise<MarketDataProviderView>;
}
