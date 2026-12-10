export class InvalidPortfolioAnalysisRequestError extends Error {
  constructor() {
    super("Portfolio analysis request is invalid.");
    this.name = "InvalidPortfolioAnalysisRequestError";
  }
}

export class InsufficientPortfolioHistoryError extends Error {
  constructor() {
    super("At least 253 synchronized daily quote dates are required.");
    this.name = "InsufficientPortfolioHistoryError";
  }
}

export class MisalignedPortfolioQuoteHistoryError extends Error {
  constructor() {
    super("Portfolio assets do not have quotes for the same trading dates.");
    this.name = "MisalignedPortfolioQuoteHistoryError";
  }
}

export class PortfolioAnalysisCursorNotFoundError extends Error {
  constructor() {
    super("The portfolio analysis pagination cursor was not found.");
    this.name = "PortfolioAnalysisCursorNotFoundError";
  }
}

export class PortfolioAnalysisNotFoundError extends Error {
  constructor() {
    super("The completed portfolio analysis was not found.");
    this.name = "PortfolioAnalysisNotFoundError";
  }
}

export class UnsupportedPortfolioCurrencyError extends Error {
  constructor() {
    super("All portfolio assets must use the portfolio base currency.");
    this.name = "UnsupportedPortfolioCurrencyError";
  }
}

export class UnsupportedBenchmarkRateCurrencyError extends Error {
  constructor() {
    super("No benchmark-rate source is configured for the portfolio base currency.");
    this.name = "UnsupportedBenchmarkRateCurrencyError";
  }
}

export class MissingBenchmarkRateDataError extends Error {
  constructor() {
    super("Benchmark-rate history is missing for the requested analysis period.");
    this.name = "MissingBenchmarkRateDataError";
  }
}

export class StaleBenchmarkRateDataError extends Error {
  constructor() {
    super("Benchmark-rate history is stale for the requested analysis period.");
    this.name = "StaleBenchmarkRateDataError";
  }
}

export class InvalidPortfolioAnalysisDataError extends Error {
  constructor() {
    super("The stored quote history cannot be analyzed.");
    this.name = "InvalidPortfolioAnalysisDataError";
  }
}
