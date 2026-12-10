import type { BenchmarkRateRepository } from "../ports/BenchmarkRateRepository.js";
import type { OfficialBenchmarkRateProvider } from "../ports/OfficialBenchmarkRateProvider.js";
import {
  InvalidBenchmarkRateRequestError,
  NoBenchmarkRateDataError,
  UnsupportedBenchmarkRateCurrencyError
} from "./BenchmarkRateErrors.js";
import type {
  BenchmarkRateObservationInput,
  BenchmarkRatePage,
  BenchmarkRateRange,
  BenchmarkRateSourceCode,
  BenchmarkRateSyncResult
} from "./BenchmarkRateTypes.js";

const maximumRangeDays = 1_830;
const maximumObservations = 2_000;

const sourceByCurrency: Readonly<Partial<Record<string, BenchmarkRateSourceCode>>> = {
  RUB: "RUONIA",
  USD: "SOFR",
  EUR: "ESTR"
};

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function supportedCurrencyCode(value: string): "RUB" | "USD" | "EUR" {
  if (value === "RUB" || value === "USD" || value === "EUR") {
    return value;
  }
  throw new UnsupportedBenchmarkRateCurrencyError();
}

function validateRange(range: BenchmarkRateRange, now: Date): void {
  if (
    !isValidDate(range.from) ||
    !isValidDate(range.through) ||
    range.from > range.through ||
    range.through > now.toISOString().slice(0, 10)
  ) {
    throw new InvalidBenchmarkRateRequestError();
  }

  const days = (
    Date.parse(`${range.through}T00:00:00.000Z`) -
    Date.parse(`${range.from}T00:00:00.000Z`)
  ) / 86_400_000;
  if (days > maximumRangeDays) {
    throw new InvalidBenchmarkRateRequestError();
  }
}

function validateObservations(
  observations: readonly BenchmarkRateObservationInput[],
  currencyCode: "RUB" | "USD" | "EUR",
  sourceCode: BenchmarkRateSourceCode,
  range: BenchmarkRateRange
): void {
  if (observations.length === 0) {
    throw new NoBenchmarkRateDataError();
  }
  if (observations.length > maximumObservations) {
    throw new InvalidBenchmarkRateRequestError();
  }

  const seenDates = new Set<string>();
  for (const observation of observations) {
    if (
      observation.currencyCode !== currencyCode ||
      observation.sourceCode !== sourceCode ||
      !isValidDate(observation.effectiveDate) ||
      observation.effectiveDate < range.from ||
      observation.effectiveDate > range.through ||
      !/^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/.test(observation.annualRatePercent) ||
      !Number.isFinite(Number(observation.annualRatePercent)) ||
      Number(observation.annualRatePercent) < -100 ||
      Number(observation.annualRatePercent) > 1_000 ||
      !observation.sourceUrl.startsWith("https://")
    ) {
      throw new InvalidBenchmarkRateRequestError();
    }
    if (seenDates.has(observation.effectiveDate)) {
      throw new InvalidBenchmarkRateRequestError();
    }
    seenDates.add(observation.effectiveDate);
  }
}

export class BenchmarkRateService {
  constructor(
    private readonly repository: BenchmarkRateRepository,
    private readonly provider: OfficialBenchmarkRateProvider,
    private readonly now: () => Date = () => new Date()
  ) {}

  async sync(
    currencyInput: string,
    range: BenchmarkRateRange
  ): Promise<BenchmarkRateSyncResult> {
    const currencyCode = supportedCurrencyCode(currencyInput.trim().toUpperCase());
    const sourceCode = sourceByCurrency[currencyCode];
    if (!sourceCode) {
      throw new UnsupportedBenchmarkRateCurrencyError();
    }
    validateRange(range, this.now());

    const observations = await this.provider.fetch(currencyCode, range);
    validateObservations(observations, currencyCode, sourceCode, range);
    const fetchedAt = this.now();
    await this.repository.upsertObservations(observations, fetchedAt);
    const items = await this.repository.listObservations(currencyCode, range);
    return { currencyCode, sourceCode, from: range.from, through: range.through, items };
  }

  async list(
    currencyInput: string,
    range: BenchmarkRateRange
  ): Promise<BenchmarkRatePage> {
    const currencyCode = supportedCurrencyCode(currencyInput.trim().toUpperCase());
    validateRange(range, this.now());
    return { items: await this.repository.listObservations(currencyCode, range) };
  }
}
