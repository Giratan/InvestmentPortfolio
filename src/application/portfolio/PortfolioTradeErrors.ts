export class InvalidTradeRequestError extends Error {
  constructor(message = "Invalid trade request.") {
    super(message);
    this.name = "InvalidTradeRequestError";
  }
}

export class TradeAssetNotInPortfolioError extends Error {
  constructor() {
    super("The asset is not part of this portfolio's positions.");
    this.name = "TradeAssetNotInPortfolioError";
  }
}

export class InsufficientInvestedAmountError extends Error {
  constructor() {
    super("Insufficient invested amount in the portfolio.");
    this.name = "InsufficientInvestedAmountError";
  }
}

export class InsufficientPositionQuantityError extends Error {
  constructor() {
    super("The position does not hold enough quantity to sell.");
    this.name = "InsufficientPositionQuantityError";
  }
}
