export class InvalidPortfolioDataError extends Error {
  constructor() {
    super("Portfolio data is invalid.");
    this.name = "InvalidPortfolioDataError";
  }
}

export class PortfolioNotFoundError extends Error {
  constructor() {
    super("The portfolio was not found.");
    this.name = "PortfolioNotFoundError";
  }
}

export class PortfolioReferenceNotFoundError extends Error {
  constructor() {
    super("A portfolio currency or active asset was not found.");
    this.name = "PortfolioReferenceNotFoundError";
  }
}
