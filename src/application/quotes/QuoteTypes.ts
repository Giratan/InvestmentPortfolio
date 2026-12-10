export interface HistoricalQuoteInput {
  tradeDate: string;
  openPrice: string;
  closePrice: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
}

export interface HistoricalQuoteView extends HistoricalQuoteInput {
  id: string;
  assetId: string;
  createdAt: Date;
  source: {
    id: string;
    code: string;
    name: string;
    type: "ADMIN_IMPORT" | "PROVIDER" | "USER_UPLOAD";
  };
}

export interface HistoricalQuoteRange {
  assetId: string;
  from: string;
  through: string;
}

export interface HistoricalQuoteCoverageEntry {
  tradeDate: string;
  sourceId: string;
  sourceCode: string;
  sourceType: "ADMIN_IMPORT" | "PROVIDER";
}

export interface LatestQuoteView {
  assetId: string;
  tradeDate: string;
  closePrice: string;
  sourceCode?: string;
}
