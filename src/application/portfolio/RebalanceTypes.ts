export interface RebalanceSuggestion {
  positionId: string;
  assetId: string;
  ticker: string;
  name: string;
  currencyCode: string;
  currentWeight: string;
  targetWeight: string;
  drift: string;
  suggestedSide: "BUY" | "SELL" | "HOLD";
  suggestedQuantity: string;
  estimatedAmountPortfolioCurrency: string;
}

export interface RebalancePlan {
  portfolioId: string;
  portfolioCurrencyCode: string;
  totalMarketValuePortfolioCurrency: string;
  cashBalancePortfolioCurrency: string;
  suggestions: readonly RebalanceSuggestion[];
}
