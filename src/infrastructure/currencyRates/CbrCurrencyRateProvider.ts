import https from "node:https";
import type {
  CurrencyRateFixingInput,
  CurrencyRateProvider
} from "../../application/ports/CurrencyRateProvider.js";
import { safePublicLookup } from "../marketData/marketDataHttp.js";
import { parseScaled, scaledDiv, scaledToString } from "../../application/shared/scaledDecimal.js";

const cbrDailyJsonUrl = "https://www.cbr-xml-daily.ru/daily_json.js";
const requestTimeoutMilliseconds = 15_000;
const maximumResponseBytes = 2 * 1024 * 1024;
const scale = 100_000_000n;

export class CurrencyRateSourceError extends Error {
  constructor(readonly code: "UNAVAILABLE" | "INVALID_RESPONSE") {
    super(`Currency rate source error: ${code}`);
    this.name = "CurrencyRateSourceError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDecimalValue(value: unknown): bigint {
  if (typeof value === "number" && Number.isFinite(value)) {
    return parseScaled(value.toFixed(8));
  }
  if (typeof value === "string" && /^\d{1,12}(?:\.\d{1,8})?$/.test(value)) {
    return parseScaled(value);
  }
  throw new CurrencyRateSourceError("INVALID_RESPONSE");
}

export function parseCbrDailyJson(payload: unknown, rateDate: string): readonly CurrencyRateFixingInput[] {
  if (!isRecord(payload) || !isRecord(payload.Valute)) {
    throw new CurrencyRateSourceError("INVALID_RESPONSE");
  }
  const fixings: CurrencyRateFixingInput[] = [];
  for (const [key, entry] of Object.entries(payload.Valute)) {
    if (!isRecord(entry)) {
      throw new CurrencyRateSourceError("INVALID_RESPONSE");
    }
    const charCode = typeof entry.CharCode === "string" ? entry.CharCode.trim().toUpperCase() : key.toUpperCase();
    const nominal = typeof entry.Nominal === "number" && Number.isInteger(entry.Nominal) && entry.Nominal > 0
      ? BigInt(entry.Nominal)
      : null;
    if (!/^[A-Z]{3}$/.test(charCode) || nominal === null) {
      continue;
    }
    let valueScaled: bigint;
    try {
      valueScaled = parseDecimalValue(entry.Value);
    } catch {
      continue;
    }
    if (valueScaled <= 0n) {
      continue;
    }
    const rateScaled = scaledDiv(valueScaled, nominal * scale);
    fixings.push({
      baseCurrencyCode: charCode,
      quoteCurrencyCode: "RUB",
      rate: scaledToString(rateScaled),
      rateDate
    });
  }
  if (fixings.length === 0) {
    throw new CurrencyRateSourceError("INVALID_RESPONSE");
  }
  return fixings;
}

export class CbrCurrencyRateProvider implements CurrencyRateProvider {
  async fetchFixings(rateDate: string): Promise<readonly CurrencyRateFixingInput[]> {
    const payload = await this.requestJson(cbrDailyJsonUrl);
    return parseCbrDailyJson(payload, rateDate);
  }

  private requestJson(url: string): Promise<unknown> {
    const target = new URL(url);
    return new Promise<unknown>((resolve, reject) => {
      let settled = false;
      const finish = (error: Error | null, value?: unknown): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve(value);
        }
      };
      const timeout = setTimeout(() => {
        request.destroy();
        finish(new CurrencyRateSourceError("UNAVAILABLE"));
      }, requestTimeoutMilliseconds);
      const request = https.get(target, {
        agent: new https.Agent({ lookup: safePublicLookup }),
        headers: { accept: "application/json" }
      }, (response) => {
        const statusCode = response.statusCode ?? 0;
        if (statusCode < 200 || statusCode >= 300) {
          response.resume();
          finish(new CurrencyRateSourceError("UNAVAILABLE"));
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytes += buffer.length;
          if (bytes > maximumResponseBytes) {
            response.destroy();
            finish(new CurrencyRateSourceError("INVALID_RESPONSE"));
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => {
          try {
            finish(null, JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            finish(new CurrencyRateSourceError("INVALID_RESPONSE"));
          }
        });
        response.on("error", () => finish(new CurrencyRateSourceError("UNAVAILABLE")));
      });
      request.on("error", () => finish(new CurrencyRateSourceError("UNAVAILABLE")));
    });
  }
}
