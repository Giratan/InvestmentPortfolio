import { InvalidHistoricalQuoteError } from "./QuoteErrors.js";
import type { HistoricalQuoteInput } from "./QuoteTypes.js";

const pricePattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/;
const volumePattern = /^(?:0|[1-9]\d{0,27})(?:\.\d{1,8})?$/;
const decimalScale = 100_000_000n;

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function toScaledDecimal(value: string, pattern: RegExp, allowZero: boolean): bigint {
  if (!pattern.test(value)) {
    throw new InvalidHistoricalQuoteError();
  }
  const [whole, fraction = ""] = value.split(".");
  const scaled = BigInt(whole!) * decimalScale + BigInt(fraction.padEnd(8, "0"));
  if (!allowZero && scaled === 0n) {
    throw new InvalidHistoricalQuoteError();
  }
  return scaled;
}

export function validateHistoricalQuoteInput(quote: HistoricalQuoteInput): void {
  if (!isValidDate(quote.tradeDate)) {
    throw new InvalidHistoricalQuoteError();
  }

  const open = toScaledDecimal(quote.openPrice, pricePattern, false);
  const close = toScaledDecimal(quote.closePrice, pricePattern, false);
  const high = toScaledDecimal(quote.highPrice, pricePattern, false);
  const low = toScaledDecimal(quote.lowPrice, pricePattern, false);
  toScaledDecimal(quote.volume, volumePattern, true);

  if (high < open || high < close || high < low || low > open || low > close) {
    throw new InvalidHistoricalQuoteError();
  }
}
