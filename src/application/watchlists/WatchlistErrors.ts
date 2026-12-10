export class WatchlistNotFoundError extends Error {
  constructor() {
    super("Watchlist was not found.");
  }
}

export class WatchlistItemNotFoundError extends Error {
  constructor() {
    super("Watchlist item was not found.");
  }
}

export class InvalidWatchlistError extends Error {}
