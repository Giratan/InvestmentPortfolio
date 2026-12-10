export interface PortfolioPositionInput {
  assetId: string;
  quantity: string;
  weight: string;
  purchasePrice: string;
  acquiredAt?: Date;
}

export interface PortfolioWriteInput {
  name: string;
  baseCurrencyId: string;
  positions: readonly PortfolioPositionInput[];
}

export interface CreatePortfolioInput extends PortfolioWriteInput {
  userId: string;
}

export interface PortfolioPositionView {
  id: string;
  asset: {
    id: string;
    ticker: string;
    name: string;
    isActive: boolean;
    currency: { code: string };
  };
  quantity: string;
  weight: string;
  purchasePrice: string;
  acquiredAt: string | null;
}

export interface PortfolioView {
  id: string;
  name: string;
  baseCurrency: { id: string; code: string; name: string };
  investedAmount: string;
  positions: readonly PortfolioPositionView[];
  createdAt: string;
  updatedAt: string;
}
