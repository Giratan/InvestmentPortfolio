import type {
  BenchmarkRateObservation,
  BenchmarkRateObservationInput,
  BenchmarkRateRange
} from "../benchmarkRates/BenchmarkRateTypes.js";

export interface BenchmarkRateRepository {
  upsertObservations(
    observations: readonly BenchmarkRateObservationInput[],
    fetchedAt: Date
  ): Promise<void>;
  listObservations(
    currencyCode: string,
    range: BenchmarkRateRange
  ): Promise<readonly BenchmarkRateObservation[]>;
}
