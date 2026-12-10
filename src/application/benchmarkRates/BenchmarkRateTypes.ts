export type BenchmarkRateSourceCode = "RUONIA" | "SOFR" | "ESTR";

export interface BenchmarkRateObservationInput {
  currencyCode: "RUB" | "USD" | "EUR";
  sourceCode: BenchmarkRateSourceCode;
  effectiveDate: string;
  annualRatePercent: string;
  sourceUrl: string;
}

export interface BenchmarkRateObservation extends BenchmarkRateObservationInput {
  id: string;
  fetchedAt: string;
}

export interface BenchmarkRateRange {
  from: string;
  through: string;
}

export interface BenchmarkRatePage {
  items: readonly BenchmarkRateObservation[];
}

export interface BenchmarkRateSyncResult extends BenchmarkRatePage {
  currencyCode: "RUB" | "USD" | "EUR";
  sourceCode: BenchmarkRateSourceCode;
  from: string;
  through: string;
}
