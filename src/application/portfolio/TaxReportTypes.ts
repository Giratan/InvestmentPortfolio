export interface TaxReportTrade {
  id: string;
  executedAt: string;
  side: "BUY" | "SELL";
  ticker: string;
  assetName: string;
  quantity: string;
  price: string;
  fee: string;
  currencyCode: string;
  settledAmount: string;
  realizedProfitLoss?: string;
  fxRate?: string;
  fxRateDate?: string;
  fxSource?: string;
  fxDirection?: "DIRECT" | "INVERSE";
}

export interface TaxReportDividend {
  corporateActionId: string;
  ticker: string;
  assetName: string;
  exDate: string;
  payDate?: string;
  amountPerShare: string;
  quantity: string;
  expectedAmountAssetCurrency: string;
  expectedAmountPortfolioCurrency?: string;
}

export interface TaxReportCashFlow {
  id: string;
  type: string;
  amount: string;
  currencyCode: string;
  createdAt: string;
  fxAmount?: string;
  fxCurrencyCode?: string;
  fxRate?: string;
}

export interface TaxReport {
  portfolioId: string;
  portfolioName: string;
  portfolioCurrencyCode: string;
  from?: string;
  through?: string;
  trades: readonly TaxReportTrade[];
  dividends: readonly TaxReportDividend[];
  cashFlows: readonly TaxReportCashFlow[];
  totals: {
    tradesCount: number;
    buySettledAmount: string;
    sellSettledAmount: string;
    totalFees: string;
    realizedProfitLoss: string;
    dividendIncomePortfolioCurrency: string;
  };
  truncated: boolean;
}
