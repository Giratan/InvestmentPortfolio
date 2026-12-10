export class InvalidHistoricalQuoteError extends Error {
  constructor() {
    super("Historical quote data is invalid.");
    this.name = "InvalidHistoricalQuoteError";
  }
}

export class QuoteAssetNotFoundError extends Error {
  constructor() {
    super("The asset for the historical quotes was not found.");
    this.name = "QuoteAssetNotFoundError";
  }
}

export interface PrivateQuoteCsvIssue {
  row: number;
  message: string;
}

export class InvalidPrivateQuoteCsvError extends Error {
  constructor(readonly issues: readonly PrivateQuoteCsvIssue[]) {
    super("Private quote CSV data is invalid.");
    this.name = "InvalidPrivateQuoteCsvError";
  }
}
