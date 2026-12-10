import assert from "node:assert/strict";
import { test } from "node:test";
import { InvalidBenchmarkRateSourceResponseError } from "../src/application/benchmarkRates/BenchmarkRateErrors.js";
import { parseOfficialBenchmarkRateResponse } from "../src/infrastructure/benchmarkRates/HttpsOfficialBenchmarkRateProvider.js";

const range = { from: "2026-12-01", through: "2026-12-09" };

test("RUONIA HTML rates are normalized from the official table", () => {
  const html = `
    <table>
      <tr><th>Дата ставки</th><th>Ставка RUONIA, % годовых</th></tr>
      <tr><td>08.12.2026</td><td>13,81</td></tr>
      <tr><td>09.12.2026</td><td>14,01</td></tr>
    </table>`;
  const result = parseOfficialBenchmarkRateResponse("RUB", html, range);
  assert.deepEqual(result.map(({ effectiveDate, annualRatePercent }) => ({
    effectiveDate,
    annualRatePercent
  })), [
    { effectiveDate: "2026-12-08", annualRatePercent: "13.81" },
    { effectiveDate: "2026-12-09", annualRatePercent: "14.01" }
  ]);
});

test("SOFR JSON rates ignore other rate types and out-of-range dates", () => {
  const payload = JSON.stringify({
    refRates: [
      { type: "SOFR", effectiveDate: "2026-12-08", percentRate: 3.91 },
      { type: "EFFR", effectiveDate: "2026-12-08", percentRate: 3.9 },
      { type: "SOFR", effectiveDate: "2026-11-30", percentRate: 3.92 }
    ]
  });
  const result = parseOfficialBenchmarkRateResponse("USD", payload, range);
  assert.deepEqual(result.map(({ effectiveDate, annualRatePercent }) => ({
    effectiveDate,
    annualRatePercent
  })), [{ effectiveDate: "2026-12-08", annualRatePercent: "3.91" }]);
});

test("€STR CSV parser handles quoted fields and returns percent observations", () => {
  const csv = [
    "KEY,TIME_PERIOD,OBS_VALUE,COMMENT_OBS",
    'EST.B.EU000A2X2A25.WT,2026-12-08,2.445,"quoted, comment"',
    "OTHER,2026-12-08,2.500,"
  ].join("\r\n");
  const result = parseOfficialBenchmarkRateResponse("EUR", csv, range);
  assert.deepEqual(result.map(({ effectiveDate, annualRatePercent }) => ({
    effectiveDate,
    annualRatePercent
  })), [{ effectiveDate: "2026-12-08", annualRatePercent: "2.445" }]);
});

test("invalid source dates and duplicate observations are rejected", () => {
  assert.throws(
    () => parseOfficialBenchmarkRateResponse(
      "USD",
      JSON.stringify({
        refRates: [{ type: "SOFR", effectiveDate: "2026-13-40", percentRate: 3.91 }]
      }),
      range
    ),
    InvalidBenchmarkRateSourceResponseError
  );
  assert.throws(
    () => parseOfficialBenchmarkRateResponse(
      "USD",
      JSON.stringify({
        refRates: [
          { type: "SOFR", effectiveDate: "2026-12-08", percentRate: 3.91 },
          { type: "SOFR", effectiveDate: "2026-12-08", percentRate: 3.92 }
        ]
      }),
      range
    ),
    InvalidBenchmarkRateSourceResponseError
  );
});
