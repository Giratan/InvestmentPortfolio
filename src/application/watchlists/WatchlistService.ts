import type { WatchlistRepository } from "../ports/WatchlistRepository.js";
import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type { PrivateHistoricalQuoteRepository } from "../ports/PrivateHistoricalQuoteRepository.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import {
  InvalidWatchlistError,
  WatchlistItemNotFoundError,
  WatchlistNotFoundError
} from "./WatchlistErrors.js";
import type {
  WatchlistInput,
  WatchlistItemInput,
  WatchlistItemView,
  WatchlistView
} from "./WatchlistTypes.js";

function validateName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 191) {
    throw new InvalidWatchlistError("Watchlist name must be between 1 and 191 characters.");
  }
  return trimmed;
}

function validateNote(note: string | undefined): string | undefined {
  if (note === undefined) {
    return undefined;
  }
  const trimmed = note.trim();
  if (trimmed.length > 512) {
    throw new InvalidWatchlistError("Note must be at most 512 characters.");
  }
  return trimmed.length === 0 ? undefined : trimmed;
}

export class WatchlistService {
  constructor(
    private readonly repository: WatchlistRepository,
    private readonly catalogRepository: CatalogRepository,
    private readonly historicalQuoteRepository: HistoricalQuoteRepository,
    private readonly privateHistoricalQuoteRepository: PrivateHistoricalQuoteRepository
  ) {}

  async list(userId: string): Promise<readonly WatchlistView[]> {
    const watchlists = await this.repository.listForUser(userId);
    return Promise.all(watchlists.map((watchlist) => this.enrichWatchlist(userId, watchlist)));
  }

  async get(userId: string, watchlistId: string): Promise<WatchlistView> {
    const watchlist = await this.repository.findOwnedBy(userId, watchlistId);
    if (!watchlist) {
      throw new WatchlistNotFoundError();
    }
    return this.enrichWatchlist(userId, watchlist);
  }

  private async enrichWatchlist(userId: string, watchlist: WatchlistView): Promise<WatchlistView> {
    if (watchlist.items.length === 0) {
      return watchlist;
    }
    const assetIds = [...new Set(watchlist.items.map((item) => item.assetId))];
    const [shared, privateQuotes] = await Promise.all([
      this.historicalQuoteRepository.listLatestForAssets(assetIds),
      this.privateHistoricalQuoteRepository.listLatestForUserAssets(userId, assetIds)
    ]);
    const latestByAsset = new Map<string, { price: string; date: string }>();
    for (const quote of [...shared, ...privateQuotes]) {
      const existing = latestByAsset.get(quote.assetId);
      if (!existing || quote.tradeDate > existing.date) {
        latestByAsset.set(quote.assetId, { price: quote.closePrice, date: quote.tradeDate });
      }
    }
    return {
      ...watchlist,
      items: watchlist.items.map((item) => {
        const latest = latestByAsset.get(item.assetId);
        return latest ? { ...item, latestPrice: latest.price, latestPriceDate: latest.date } : item;
      })
    };
  }

  async create(userId: string, input: WatchlistInput): Promise<WatchlistView> {
    return this.repository.create(userId, { name: validateName(input.name) });
  }

  async update(userId: string, watchlistId: string, input: WatchlistInput): Promise<WatchlistView> {
    const updated = await this.repository.update(userId, watchlistId, { name: validateName(input.name) });
    if (!updated) {
      throw new WatchlistNotFoundError();
    }
    return updated;
  }

  async remove(userId: string, watchlistId: string): Promise<void> {
    const deleted = await this.repository.delete(userId, watchlistId);
    if (!deleted) {
      throw new WatchlistNotFoundError();
    }
  }

  async addItem(userId: string, watchlistId: string, input: WatchlistItemInput): Promise<WatchlistItemView> {
    await this.get(userId, watchlistId);
    const asset = await this.catalogRepository.findAssetById(input.assetId);
    if (!asset || !asset.isActive) {
      throw new InvalidWatchlistError("Asset was not found or is inactive.");
    }
    const item = await this.repository.addItem(userId, watchlistId, {
      assetId: input.assetId,
      note: validateNote(input.note)
    });
    if (!item) {
      throw new WatchlistNotFoundError();
    }
    return this.enrichItem(userId, item);
  }

  async removeItem(userId: string, watchlistId: string, itemId: string): Promise<void> {
    await this.get(userId, watchlistId);
    const deleted = await this.repository.removeItem(userId, watchlistId, itemId);
    if (!deleted) {
      throw new WatchlistItemNotFoundError();
    }
  }

  private async enrichItem(userId: string, item: WatchlistItemView): Promise<WatchlistItemView> {
    const assetIds = [item.assetId];
    const [shared, privateQuote] = await Promise.all([
      this.historicalQuoteRepository.listLatestForAssets(assetIds),
      this.privateHistoricalQuoteRepository.listLatestForUserAssets(userId, assetIds)
    ]);
    const candidates = [...shared, ...privateQuote];
    if (candidates.length === 0) {
      return item;
    }
    candidates.sort((a, b) => b.tradeDate.localeCompare(a.tradeDate));
    const latest = candidates[0];
    if (!latest) {
      return item;
    }
    return { ...item, latestPrice: latest.closePrice, latestPriceDate: latest.tradeDate };
  }
}
