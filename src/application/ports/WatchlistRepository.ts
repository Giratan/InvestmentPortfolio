import type {
  WatchlistInput,
  WatchlistItemInput,
  WatchlistItemView,
  WatchlistView
} from "../watchlists/WatchlistTypes.js";

export interface WatchlistRepository {
  listForUser(userId: string): Promise<readonly WatchlistView[]>;
  findOwnedBy(userId: string, watchlistId: string): Promise<WatchlistView | null>;
  create(userId: string, input: WatchlistInput): Promise<WatchlistView>;
  update(userId: string, watchlistId: string, input: WatchlistInput): Promise<WatchlistView | null>;
  delete(userId: string, watchlistId: string): Promise<boolean>;
  addItem(userId: string, watchlistId: string, input: WatchlistItemInput): Promise<WatchlistItemView | null>;
  removeItem(userId: string, watchlistId: string, itemId: string): Promise<boolean>;
}
