export interface PortfolioValuationPosition {
  positionId: string;
  assetId: string;
  ticker: string;
  name: string;
  quantity: string;
  weight: string;
  currencyCode: string;
  latestPrice?: string;
  latestTradeDate?: string;
  priceSource?: "SHARED" | "PRIVATE";
  marketValueAssetCurrency?: string;
  marketValuePortfolioCurrency?: string;
  costBasisPortfolioCurrency?: string;
  unrealizedProfitLoss?: string;
  fxRate?: string;
  fxRateDate?: string;
  fxSource?: string;
  fxDirection?: "DIRECT" | "INVERSE";
}

export interface PortfolioValuation {
  portfolioId: string;
  name: string;
  portfolioCurrencyCode: string;
  investedAmount: string;
  positions: readonly PortfolioValuationPosition[];
  unpricedPositions: number;
  totals: {
    marketValuePortfolioCurrency: string;
    costBasisPortfolioCurrency: string;
    unrealizedProfitLoss: string;
    totalPortfolioValue: string;
  };
}
