export type CorporateActionType = "DIVIDEND" | "SPLIT";

export interface CorporateActionView {
  id: string;
  assetId: string;
  asset?: { id: string; ticker: string; name: string };
  type: CorporateActionType;
  amountPerShare?: string;
  splitRatio?: string;
  exDate: string;
  payDate?: string;
  source: string;
  createdAt: string;
}

export interface CorporateActionInput {
  assetId: string;
  type: CorporateActionType;
  amountPerShare?: string;
  splitRatio?: string;
  exDate: string;
  payDate?: string;
}

export interface CorporateActionListFilter {
  assetId?: string;
  type?: CorporateActionType;
  from?: string;
  through?: string;
  limit?: number;
}

export interface CorporateActionPage {
  items: readonly CorporateActionView[];
}

export interface PositionDividendSummary {
  assetId: string;
  ticker: string;
  currencyCode: string;
  quantity: string;
  purchasePrice: string;
  upcomingDividends: readonly {
    id: string;
    amountPerShare: string;
    exDate: string;
    payDate?: string;
    expectedAmount: string;
    expectedAmountPortfolioCurrency?: string;
  }[];
  annualDividendPerShare?: string;
  yieldOnCost?: string;
  expectedAnnualIncomePortfolioCurrency?: string;
}

export interface PortfolioDividends {
  portfolioId: string;
  portfolioCurrencyCode: string;
  positions: readonly PositionDividendSummary[];
}
