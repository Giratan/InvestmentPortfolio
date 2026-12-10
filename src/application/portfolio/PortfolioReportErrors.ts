export class PortfolioReportNotFoundError extends Error {
  constructor() {
    super("The HTML report was not found.");
    this.name = "PortfolioReportNotFoundError";
  }
}

export class InvalidStoredPortfolioReportError extends Error {
  constructor() {
    super("The stored HTML report is invalid.");
    this.name = "InvalidStoredPortfolioReportError";
  }
}
