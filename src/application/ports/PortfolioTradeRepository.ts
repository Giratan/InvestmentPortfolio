import type {
  PortfolioTradeView,
  TradePage,
  TradeSide
} from "../portfolio/PortfolioTradeTypes.js";

export interface ExecuteTradeInput {
  portfolioId: string;
  positionId: string;
  assetId: string;
  side: TradeSide;
  quantity: string;
  price: string;
  fee: string;
  assetCurrencyCode: string;
  portfolioCurrencyCode: string;
  settledAmount: string;
  realizedProfitLoss?: string;
  fx?: {
    rate: string;
    rateDate: string;
    source: string;
    direction: "DIRECT" | "INVERSE";
  };
  executedAt: Date;
}

export interface PortfolioTradeRepository {
  executeTrade(input: ExecuteTradeInput): Promise<PortfolioTradeView>;
  listTrades(
    portfolioId: string,
    options: { limit: number; cursor?: string }
  ): Promise<TradePage>;
  listTradesForPeriod(
    portfolioId: string,
    options: { from?: string; through?: string; limit: number }
  ): Promise<readonly PortfolioTradeView[]>;
}
