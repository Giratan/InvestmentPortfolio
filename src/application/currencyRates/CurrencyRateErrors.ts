export class InvalidCurrencyRateRequestError extends Error {
  constructor(message = "Invalid currency-rate request.") {
    super(message);
    this.name = "InvalidCurrencyRateRequestError";
  }
}

export class CurrencyRateNotFoundError extends Error {
  constructor() {
    super("No exchange rate was found for this currency pair.");
    this.name = "CurrencyRateNotFoundError";
  }
}

export class CurrencyRateSourceUnavailableError extends Error {
  constructor() {
    super("The official currency-rate source is unavailable or returned invalid data.");
    this.name = "CurrencyRateSourceUnavailableError";
  }
}
