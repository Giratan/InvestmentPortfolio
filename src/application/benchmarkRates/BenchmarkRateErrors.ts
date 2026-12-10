export class InvalidBenchmarkRateRequestError extends Error {
  constructor() {
    super("Invalid benchmark-rate request.");
    this.name = "InvalidBenchmarkRateRequestError";
  }
}

export class UnsupportedBenchmarkRateCurrencyError extends Error {
  constructor() {
    super("No benchmark rate is configured for this currency.");
    this.name = "UnsupportedBenchmarkRateCurrencyError";
  }
}

export class BenchmarkRateSourceUnavailableError extends Error {
  constructor() {
    super("The official benchmark-rate source is unavailable.");
    this.name = "BenchmarkRateSourceUnavailableError";
  }
}

export class InvalidBenchmarkRateSourceResponseError extends Error {
  constructor() {
    super("The official benchmark-rate source returned invalid data.");
    this.name = "InvalidBenchmarkRateSourceResponseError";
  }
}

export class NoBenchmarkRateDataError extends Error {
  constructor() {
    super("The official source returned no benchmark rates for this range.");
    this.name = "NoBenchmarkRateDataError";
  }
}
