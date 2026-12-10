export class DuplicateMarketDataProviderError extends Error {
  constructor() {
    super("A market data provider with that code already exists.");
    this.name = "DuplicateMarketDataProviderError";
  }
}

export class MarketDataProviderNotFoundError extends Error {
  constructor() {
    super("The market data provider was not found.");
    this.name = "MarketDataProviderNotFoundError";
  }
}

export class InvalidMarketDataProviderError extends Error {
  constructor() {
    super("The market data provider configuration is invalid.");
    this.name = "InvalidMarketDataProviderError";
  }
}
