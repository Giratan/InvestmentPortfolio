export interface WatchlistItemView {
  id: string;
  assetId: string;
  ticker: string;
  name: string;
  currencyCode: string;
  note?: string;
  latestPrice?: string;
  latestPriceDate?: string;
  createdAt: string;
}

export interface WatchlistView {
  id: string;
  name: string;
  items: readonly WatchlistItemView[];
  createdAt: string;
  updatedAt: string;
}

export interface WatchlistInput {
  name: string;
}

export interface WatchlistItemInput {
  assetId: string;
  note?: string;
}
