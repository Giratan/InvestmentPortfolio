import type {
  BenchmarkRateObservationInput,
  BenchmarkRateRange
} from "../benchmarkRates/BenchmarkRateTypes.js";

export interface OfficialBenchmarkRateProvider {
  fetch(
    currencyCode: string,
    range: BenchmarkRateRange
  ): Promise<readonly BenchmarkRateObservationInput[]>;
}
