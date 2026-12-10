import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateBenchmarkAccrual } from "../src/application/portfolio/BenchmarkRateAccrual.js";
import {
  MissingBenchmarkRateDataError,
  StaleBenchmarkRateDataError
} from "../src/application/portfolio/PortfolioAnalysisErrors.js";
import type { BenchmarkRateObservation } from "../src/application/benchmarkRates/BenchmarkRateTypes.js";

function observation(
  effectiveDate: string,
  annualRatePercent: string,
  currencyCode: "RUB" | "USD" | "EUR" = "USD"
): BenchmarkRateObservation {
  const sourceCode = currencyCode === "RUB"
    ? "RUONIA"
    : currencyCode === "USD"
      ? "SOFR"
      : "ESTR";
  return {
    id: `${sourceCode}-${effectiveDate}`,
    currencyCode,
    sourceCode,
    effectiveDate,
    annualRatePercent,
    sourceUrl: "https://example.test/official-rates",
    fetchedAt: "2025-01-02T09:00:00.000Z"
  };
}

test("benchmark accrual carries Friday fixing over a weekend using ACT/360", () => {
  const result = calculateBenchmarkAccrual(
    "USD",
    ["2025-01-03", "2025-01-06"],
    [observation("2025-01-03", "4")]
  );
  assert.equal(result.assumption.dayCountBasis, "ACT/360");
  assert.equal(result.intervalReturns.length, 1);
  assert(Math.abs(result.intervalReturns[0]! - 0.04 * 3 / 360) < 1e-12);
  assert.deepEqual(
    result.assumption.fixings.map(({ effectiveDate }) => effectiveDate),
    ["2025-01-03"]
  );
});

test("benchmark accrual carries the prior fixing over a market holiday", () => {
  const result = calculateBenchmarkAccrual(
    "USD",
    ["2025-01-17", "2025-01-21"],
    [observation("2025-01-17", "4")]
  );
  assert(Math.abs(result.intervalReturns[0]! - 0.04 * 4 / 360) < 1e-12);
});

test("benchmark accrual compounds fixing periods and applies RUONIA leap-year fractions", () => {
  const sofr = calculateBenchmarkAccrual(
    "USD",
    ["2025-01-03", "2025-01-07"],
    [
      observation("2025-01-03", "4"),
      observation("2025-01-06", "5")
    ]
  );
  const expected = (1 + 0.04 * 3 / 360) * (1 + 0.05 / 360) - 1;
  assert(Math.abs(sofr.intervalReturns[0]! - expected) < 1e-12);
  assert.equal(sofr.assumption.fixings.length, 2);

  const ruonia = calculateBenchmarkAccrual(
    "RUB",
    ["2025-01-02", "2025-01-03"],
    [observation("2025-01-02", "36.5", "RUB")]
  );
  assert.equal(ruonia.assumption.dayCountBasis, "ACT/ACT (365/366)");
  assert(Math.abs(ruonia.intervalReturns[0]! - 0.001) < 1e-12);

  const acrossYearBoundary = calculateBenchmarkAccrual(
    "RUB",
    ["2023-12-30", "2024-01-02"],
    [observation("2023-12-30", "36.5", "RUB")]
  );
  const expectedYearBoundaryReturn = 0.365 * (1 / 365 + 2 / 366);
  assert(Math.abs(
    acrossYearBoundary.intervalReturns[0]! - expectedYearBoundaryReturn
  ) < 1e-12);
});

test("benchmark accrual allows a seven-day fixing age but rejects stale or missing data", () => {
  const fresh = calculateBenchmarkAccrual(
    "USD",
    ["2025-01-10", "2025-01-18"],
    [observation("2025-01-10", "4")]
  );
  assert.equal(fresh.intervalReturns.length, 1);

  assert.throws(
    () => calculateBenchmarkAccrual(
      "USD",
      ["2025-01-10", "2025-01-19"],
      [observation("2025-01-10", "4")]
    ),
    StaleBenchmarkRateDataError
  );
  assert.throws(
    () => calculateBenchmarkAccrual("USD", ["2025-01-10", "2025-01-11"], []),
    MissingBenchmarkRateDataError
  );
});
