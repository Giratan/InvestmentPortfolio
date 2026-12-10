export type TradeSide = "BUY" | "SELL";

export interface PortfolioTradeView {
  id: string;
  portfolioId: string;
  assetId: string;
  asset: { id: string; ticker: string; name: string };
  side: TradeSide;
  quantity: string;
  price: string;
  fee: string;
  currencyCode: string;
  settledAmount: string;
  realizedProfitLoss?: string;
  portfolioCurrencyCode: string;
  fxRate?: string;
  fxRateDate?: string;
  fxSource?: string;
  fxDirection?: "DIRECT" | "INVERSE";
  executedAt: string;
  createdAt: string;
}

export interface TradeWriteInput {
  assetId: string;
  side: TradeSide;
  quantity: string;
  price: string;
  fee?: string;
  executedAt?: string;
}

export interface TradePage {
  items: readonly PortfolioTradeView[];
  nextCursor?: string;
}
