import { isIP } from "node:net";
import * as https from "node:https";
import type { OfficialBenchmarkRateProvider } from "../../application/ports/OfficialBenchmarkRateProvider.js";
import {
  BenchmarkRateSourceUnavailableError,
  InvalidBenchmarkRateSourceResponseError
} from "../../application/benchmarkRates/BenchmarkRateErrors.js";
import type {
  BenchmarkRateObservationInput,
  BenchmarkRateRange,
  BenchmarkRateSourceCode
} from "../../application/benchmarkRates/BenchmarkRateTypes.js";
import { safePublicLookup } from "../marketData/HttpsRealtimeMarketDataFetcher.js";

const requestTimeoutMilliseconds = 10_000;
const maximumResponseBytes = 2_000_000;
const sourceCurrency: Readonly<Record<string, "RUB" | "USD" | "EUR">> = {
  RUB: "RUB",
  USD: "USD",
  EUR: "EUR"
};
const sourceCodeByCurrency: Readonly<Record<string, BenchmarkRateSourceCode>> = {
  RUB: "RUONIA",
  USD: "SOFR",
  EUR: "ESTR"
};
const sourceUrlByCode: Readonly<Record<BenchmarkRateSourceCode, string>> = {
  RUONIA: "https://www.cbr.ru/hd_base/ruonia/dynamics/",
  SOFR: "https://markets.newyorkfed.org/api/rates/secured/sofr/search.json",
  ESTR: "https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT"
};

function parseSourceRate(value: unknown, decimalSeparator: "." | ","): string {
  const raw = typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : typeof value === "string"
      ? value.trim()
      : "";
  const normalized = decimalSeparator === ","
    ? raw.replace(/\s/g, "").replace(",", ".")
    : raw;
  if (!/^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/.test(normalized)) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < -100 || parsed > 1_000) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  return normalized;
}

function parseDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  return value;
}

function inRange(date: string, range: BenchmarkRateRange): boolean {
  return date >= range.from && date <= range.through;
}

function decodeHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&comma;/gi, ",")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_match, decimal: string) =>
      String.fromCodePoint(Number(decimal))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_match, hexadecimal: string) =>
      String.fromCodePoint(Number.parseInt(hexadecimal, 16))
    )
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCbrDate(value: string): string {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  return parseDate(`${match[3]}-${match[2]}-${match[1]}`);
}

function parseRuoniaHtml(
  payload: string,
  range: BenchmarkRateRange,
  sourceUrl: string
): BenchmarkRateObservationInput[] {
  const tables = payload.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  const targetTable = tables.find((table) => {
    const text = decodeHtml(table);
    return text.includes("Дата ставки") && text.includes("Ставка RUONIA");
  });
  if (!targetTable) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const rows = [...targetTable.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const observations = rows.flatMap((rowMatch): BenchmarkRateObservationInput[] => {
    const cells = [...rowMatch[1]!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((cell) => decodeHtml(cell[1]!));
    if (cells.length < 2 || !/^\d{2}\.\d{2}\.\d{4}$/.test(cells[0]!)) {
      return [];
    }
    const effectiveDate = parseCbrDate(cells[0]!);
    if (!inRange(effectiveDate, range)) {
      return [];
    }
    return [{
      currencyCode: "RUB",
      sourceCode: "RUONIA",
      effectiveDate,
      annualRatePercent: parseSourceRate(cells[1], ","),
      sourceUrl
    }];
  });
  return validateUniqueDates(observations);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSofrJson(
  payload: unknown,
  range: BenchmarkRateRange,
  sourceUrl: string
): BenchmarkRateObservationInput[] {
  if (!isRecord(payload) || !Array.isArray(payload.refRates)) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const observations = payload.refRates.flatMap((record): BenchmarkRateObservationInput[] => {
    if (!isRecord(record) || record.type !== "SOFR") {
      return [];
    }
    const effectiveDate = parseDate(record.effectiveDate);
    if (!inRange(effectiveDate, range)) {
      return [];
    }
    return [{
      currencyCode: "USD",
      sourceCode: "SOFR",
      effectiveDate,
      annualRatePercent: parseSourceRate(record.percentRate, "."),
      sourceUrl
    }];
  });
  return validateUniqueDates(observations);
}

function parseCsv(payload: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let index = 0; index < payload.length; index++) {
    const character = payload[index]!;
    if (character === "\"") {
      if (inQuotes && payload[index + 1] === "\"") {
        cell += "\"";
        index++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (character === "," && !inQuotes) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !inQuotes) {
      if (character === "\r" && payload[index + 1] === "\n") {
        index++;
      }
      row.push(cell);
      if (row.some((value) => value.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (inQuotes) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function parseEstrCsv(
  payload: string,
  range: BenchmarkRateRange,
  sourceUrl: string
): BenchmarkRateObservationInput[] {
  const rows = parseCsv(payload);
  const header = rows[0];
  if (!header) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const dateIndex = header.indexOf("TIME_PERIOD");
  const valueIndex = header.indexOf("OBS_VALUE");
  const keyIndex = header.indexOf("KEY");
  if (dateIndex < 0 || valueIndex < 0 || keyIndex < 0) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
  const observations = rows.slice(1).flatMap((row): BenchmarkRateObservationInput[] => {
    if (row[keyIndex] !== "EST.B.EU000A2X2A25.WT") {
      return [];
    }
    const effectiveDate = parseDate(row[dateIndex]);
    if (!inRange(effectiveDate, range)) {
      return [];
    }
    return [{
      currencyCode: "EUR",
      sourceCode: "ESTR",
      effectiveDate,
      annualRatePercent: parseSourceRate(row[valueIndex], "."),
      sourceUrl
    }];
  });
  return validateUniqueDates(observations);
}

function validateUniqueDates(
  observations: BenchmarkRateObservationInput[]
): BenchmarkRateObservationInput[] {
  const seen = new Set<string>();
  for (const observation of observations) {
    if (seen.has(observation.effectiveDate)) {
      throw new InvalidBenchmarkRateSourceResponseError();
    }
    seen.add(observation.effectiveDate);
  }
  return observations.sort((left, right) =>
    left.effectiveDate.localeCompare(right.effectiveDate)
  );
}

function formatCbrDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${month}/${day}/${year}`;
}

function createRequestUrl(
  currencyCode: string,
  range: BenchmarkRateRange
): URL {
  if (currencyCode === "RUB") {
    const url = new URL(sourceUrlByCode.RUONIA);
    url.searchParams.set("UniDbQuery.FromDate", formatCbrDate(range.from));
    url.searchParams.set("UniDbQuery.ToDate", formatCbrDate(range.through));
    url.searchParams.set("UniDbQuery.Posted", "True");
    return url;
  }
  if (currencyCode === "USD") {
    const url = new URL(sourceUrlByCode.SOFR);
    url.searchParams.set("startDate", `${range.from.slice(5, 7)}/${range.from.slice(8, 10)}/${range.from.slice(0, 4)}`);
    url.searchParams.set("endDate", `${range.through.slice(5, 7)}/${range.through.slice(8, 10)}/${range.through.slice(0, 4)}`);
    return url;
  }
  const url = new URL(sourceUrlByCode.ESTR);
  url.searchParams.set("format", "csvdata");
  url.searchParams.set("startPeriod", range.from);
  url.searchParams.set("endPeriod", range.through);
  return url;
}

function validateSourceUrl(url: URL, currencyCode: string): void {
  const expectedHost = currencyCode === "RUB"
    ? "www.cbr.ru"
    : currencyCode === "USD"
      ? "markets.newyorkfed.org"
      : "data-api.ecb.europa.eu";
  if (
    url.protocol !== "https:" ||
    url.hostname !== expectedHost ||
    url.username ||
    url.password ||
    url.hash ||
    isIP(url.hostname)
  ) {
    throw new InvalidBenchmarkRateSourceResponseError();
  }
}

async function fetchText(url: URL, accept: string): Promise<string> {
  const agent = new https.Agent({ lookup: safePublicLookup });
  try {
    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      const finish = (error: Error | null, value?: string): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve(value ?? "");
        }
      };
      const timeout = setTimeout(() => {
        request.destroy();
        finish(new BenchmarkRateSourceUnavailableError());
      }, requestTimeoutMilliseconds);
      const request = https.request(url, {
        method: "GET",
        headers: {
          accept,
          "accept-encoding": "identity",
          "user-agent": "InvestmentPortfolioBenchmarkRates/1.0"
        },
        agent
      }, (response) => {
        if ((response.statusCode ?? 0) < 200 || (response.statusCode ?? 0) >= 300) {
          response.resume();
          finish(new BenchmarkRateSourceUnavailableError());
          return;
        }
        const contentType = response.headers["content-type"]
          ?.split(";")[0]?.trim().toLowerCase();
        if (!contentType || !accept.split(",").some((type) =>
          type.trim().toLowerCase() === contentType
        )) {
          response.resume();
          finish(new InvalidBenchmarkRateSourceResponseError());
          return;
        }
        const chunks: Buffer[] = [];
        let responseBytes = 0;
        response.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          responseBytes += buffer.length;
          if (responseBytes > maximumResponseBytes) {
            response.destroy();
            finish(new InvalidBenchmarkRateSourceResponseError());
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => finish(null, Buffer.concat(chunks).toString("utf8")));
        response.on("error", () => finish(new BenchmarkRateSourceUnavailableError()));
      });
      request.on("error", () => finish(new BenchmarkRateSourceUnavailableError()));
      request.end();
    });
  } finally {
    agent.destroy();
  }
}

export function parseOfficialBenchmarkRateResponse(
  currencyCode: string,
  payload: string,
  range: BenchmarkRateRange
): readonly BenchmarkRateObservationInput[] {
  if (currencyCode === "RUB") {
    return parseRuoniaHtml(payload, range, sourceUrlByCode.RUONIA);
  }
  if (currencyCode === "USD") {
    let data: unknown;
    try {
      data = JSON.parse(payload);
    } catch {
      throw new InvalidBenchmarkRateSourceResponseError();
    }
    return parseSofrJson(data, range, sourceUrlByCode.SOFR);
  }
  if (currencyCode === "EUR") {
    return parseEstrCsv(payload, range, sourceUrlByCode.ESTR);
  }
  throw new InvalidBenchmarkRateSourceResponseError();
}

export class HttpsOfficialBenchmarkRateProvider implements OfficialBenchmarkRateProvider {
  async fetch(
    currencyCodeInput: string,
    range: BenchmarkRateRange
  ): Promise<readonly BenchmarkRateObservationInput[]> {
    const currencyCode = currencyCodeInput.trim().toUpperCase();
    if (!sourceCurrency[currencyCode] || !sourceCodeByCurrency[currencyCode]) {
      throw new InvalidBenchmarkRateSourceResponseError();
    }
    const url = createRequestUrl(currencyCode, range);
    validateSourceUrl(url, currencyCode);
    const accept = currencyCode === "RUB"
      ? "text/html"
      : currencyCode === "USD"
        ? "application/json"
        : "text/csv";
    const payload = await fetchText(url, accept);
    return parseOfficialBenchmarkRateResponse(currencyCode, payload, range);
  }
}
