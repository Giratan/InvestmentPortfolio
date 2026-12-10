import type { BenchmarkRateObservation } from "../benchmarkRates/BenchmarkRateTypes.js";
import {
  InvalidPortfolioAnalysisDataError,
  MissingBenchmarkRateDataError,
  StaleBenchmarkRateDataError
} from "./PortfolioAnalysisErrors.js";
import type {
  BenchmarkRateAssumption,
  BenchmarkRateFixingProvenance
} from "./PortfolioAnalysisTypes.js";

const maximumFixingAgeDays = 7;
const dayCountBasisByCurrency = {
  RUB: "ACT/ACT (365/366)",
  USD: "ACT/360",
  EUR: "ACT/360"
} as const;
const sourceCodeByCurrency = {
  RUB: "RUONIA",
  USD: "SOFR",
  EUR: "ESTR"
} as const;

export interface BenchmarkAccrualResult {
  intervalReturns: readonly number[];
  assumption: BenchmarkRateAssumption;
}

function dayNumber(date: string): number {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new InvalidPortfolioAnalysisDataError();
  }
  return parsed.getTime() / 86_400_000;
}

function dateFromDayNumber(value: number): string {
  return new Date(value * 86_400_000).toISOString().slice(0, 10);
}

function ruoniaYearFraction(startDay: number, endDay: number): number {
  let fraction = 0;
  for (let accrualDay = startDay + 1; accrualDay <= endDay; accrualDay++) {
    const year = new Date(accrualDay * 86_400_000).getUTCFullYear();
    const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    fraction += 1 / (isLeapYear ? 366 : 365);
  }
  return fraction;
}

function toProvenance(
  observation: BenchmarkRateObservation
): BenchmarkRateFixingProvenance {
  return {
    effectiveDate: observation.effectiveDate,
    annualRatePercent: observation.annualRatePercent,
    sourceUrl: observation.sourceUrl,
    fetchedAt: observation.fetchedAt
  };
}

export function calculateBenchmarkAccrual(
  currencyCode: string,
  quoteDates: readonly string[],
  observations: readonly BenchmarkRateObservation[]
): BenchmarkAccrualResult {
  if (currencyCode !== "RUB" && currencyCode !== "USD" && currencyCode !== "EUR") {
    throw new InvalidPortfolioAnalysisDataError();
  }

  const sourceCode = sourceCodeByCurrency[currencyCode];
  const dayCountBasis = dayCountBasisByCurrency[currencyCode];
  const sortedObservations = [...observations].sort((left, right) =>
    left.effectiveDate.localeCompare(right.effectiveDate)
  );
  const datesSeen = new Set<string>();
  for (const observation of sortedObservations) {
    const annualRate = Number(observation.annualRatePercent);
    if (
      observation.currencyCode !== currencyCode ||
      observation.sourceCode !== sourceCode ||
      !Number.isFinite(annualRate) ||
      annualRate < -100 ||
      annualRate > 1_000 ||
      !Number.isFinite(Date.parse(observation.fetchedAt)) ||
      !observation.sourceUrl.startsWith("https://") ||
      datesSeen.has(observation.effectiveDate)
    ) {
      throw new InvalidPortfolioAnalysisDataError();
    }
    dayNumber(observation.effectiveDate);
    datesSeen.add(observation.effectiveDate);
  }

  if (sortedObservations.length === 0) {
    throw new MissingBenchmarkRateDataError();
  }

  const usedFixings = new Map<string, BenchmarkRateFixingProvenance>();
  const intervalReturns: number[] = [];
  let fixingIndex = -1;

  for (let index = 1; index < quoteDates.length; index++) {
    let cursor = dayNumber(quoteDates[index - 1]!);
    const intervalEnd = dayNumber(quoteDates[index]!);
    if (intervalEnd <= cursor) {
      throw new InvalidPortfolioAnalysisDataError();
    }
    let growth = 1;

    while (cursor < intervalEnd) {
      while (
        fixingIndex + 1 < sortedObservations.length &&
        dayNumber(sortedObservations[fixingIndex + 1]!.effectiveDate) <= cursor
      ) {
        fixingIndex++;
      }
      if (fixingIndex < 0) {
        throw new MissingBenchmarkRateDataError();
      }

      const fixing = sortedObservations[fixingIndex]!;
      const nextFixing = sortedObservations[fixingIndex + 1];
      const nextFixingDay = nextFixing
        ? dayNumber(nextFixing.effectiveDate)
        : intervalEnd;
      const chunkEnd = Math.min(intervalEnd, nextFixingDay);
      const lastAccrualDay = chunkEnd - 1;
      if (lastAccrualDay - dayNumber(fixing.effectiveDate) > maximumFixingAgeDays) {
        throw new StaleBenchmarkRateDataError();
      }

      const yearFraction = currencyCode === "RUB"
        ? ruoniaYearFraction(cursor, chunkEnd)
        : (chunkEnd - cursor) / 360;
      const periodFactor = 1 +
        Number(fixing.annualRatePercent) / 100 * yearFraction;
      if (!Number.isFinite(periodFactor) || periodFactor <= 0) {
        throw new InvalidPortfolioAnalysisDataError();
      }
      growth *= periodFactor;
      if (!Number.isFinite(growth)) {
        throw new InvalidPortfolioAnalysisDataError();
      }
      usedFixings.set(fixing.effectiveDate, toProvenance(fixing));
      cursor = chunkEnd;
    }

    intervalReturns.push(growth - 1);
  }

  const fixings = [...usedFixings.values()].sort((left, right) =>
    left.effectiveDate.localeCompare(right.effectiveDate)
  );
  return {
    intervalReturns,
    assumption: {
      currencyCode,
      sourceCode,
      dayCountBasis,
      fixings
    }
  };
}

export function benchmarkRateQueryStart(from: string): string {
  return dateFromDayNumber(dayNumber(from) - maximumFixingAgeDays);
}
