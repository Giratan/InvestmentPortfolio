const scale = 100_000_000n;

import {
  parseScaled,
  scaledDiv,
  scaledToString
} from "../shared/scaledDecimal.js";
import type { CurrencyRateProvider } from "../ports/CurrencyRateProvider.js";
import type { CurrencyRateRepository } from "../ports/CurrencyRateRepository.js";
import {
  CurrencyRateSourceUnavailableError,
  InvalidCurrencyRateRequestError
} from "./CurrencyRateErrors.js";
import type {
  CurrencyRateListFilter,
  CurrencyRatePage,
  CurrencyRateRecord,
  ManualCurrencyRateInput
} from "./CurrencyRateTypes.js";

const currencyCodePattern = /^[A-Z]{3}$/;
const ratePattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,8})?$/;
const maximumRate = 1_000_000;
const maximumRangeDays = 3_650;
const maximumListLimit = 500;

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeCurrencyCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!currencyCodePattern.test(code)) {
    throw new InvalidCurrencyRateRequestError("Currency code must be a three-letter ISO code.");
  }
  return code;
}

function validateRate(rate: string): void {
  if (!ratePattern.test(rate) || parseScaled(rate) <= 0n || Number(rate) > maximumRate) {
    throw new InvalidCurrencyRateRequestError("Exchange rate is out of range.");
  }
}

export interface CurrencyRateSyncResult {
  rateDate: string;
  source: string;
  syncedCount: number;
}

export class CurrencyRateService {
  constructor(
    private readonly repository: CurrencyRateRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly provider?: CurrencyRateProvider
  ) {}

  async upsertManualRate(input: ManualCurrencyRateInput): Promise<CurrencyRateRecord> {
    const baseCurrencyCode = normalizeCurrencyCode(input.baseCurrencyCode);
    const quoteCurrencyCode = normalizeCurrencyCode(input.quoteCurrencyCode);
    if (baseCurrencyCode === quoteCurrencyCode) {
      throw new InvalidCurrencyRateRequestError("Base and quote currencies must differ.");
    }
    validateRate(input.rate);
    const today = this.now().toISOString().slice(0, 10);
    const rateDate = input.rateDate ?? today;
    if (!isValidDate(rateDate) || rateDate > today) {
      throw new InvalidCurrencyRateRequestError("Rate date is invalid or in the future.");
    }
    return this.repository.upsertRate({
      baseCurrencyCode,
      quoteCurrencyCode,
      rate: input.rate,
      rateDate,
      source: "MANUAL"
    });
  }

  async list(filter: CurrencyRateListFilter): Promise<CurrencyRatePage> {
    const normalized: CurrencyRateListFilter = { ...filter };
    if (filter.baseCurrencyCode !== undefined) {
      normalized.baseCurrencyCode = normalizeCurrencyCode(filter.baseCurrencyCode);
    }
    if (filter.quoteCurrencyCode !== undefined) {
      normalized.quoteCurrencyCode = normalizeCurrencyCode(filter.quoteCurrencyCode);
    }
    if (filter.from !== undefined || filter.through !== undefined) {
      const from = filter.from ?? "1970-01-01";
      const through = filter.through ?? this.now().toISOString().slice(0, 10);
      if (!isValidDate(from) || !isValidDate(through) || from > through) {
        throw new InvalidCurrencyRateRequestError("Invalid rate date range.");
      }
      const days = (Date.parse(`${through}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000;
      if (days > maximumRangeDays) {
        throw new InvalidCurrencyRateRequestError("Rate range is too large.");
      }
      normalized.from = from;
      normalized.through = through;
    }
    const limit = filter.limit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > maximumListLimit) {
      throw new InvalidCurrencyRateRequestError("Invalid limit.");
    }
    normalized.limit = limit;
    return this.repository.listRates(normalized);
  }

  async syncOfficialRates(): Promise<CurrencyRateSyncResult> {
    if (!this.provider) {
      throw new CurrencyRateSourceUnavailableError();
    }
    const rateDate = this.now().toISOString().slice(0, 10);
    let fixings: readonly { baseCurrencyCode: string; quoteCurrencyCode: string; rate: string; rateDate: string }[];
    try {
      fixings = await this.provider.fetchFixings(rateDate);
    } catch {
      throw new CurrencyRateSourceUnavailableError();
    }
    if (fixings.length === 0 || fixings.length > 500) {
      throw new CurrencyRateSourceUnavailableError();
    }
    for (const fixing of fixings) {
      try {
        validateRate(fixing.rate);
      } catch {
        throw new CurrencyRateSourceUnavailableError();
      }
      if (
        fixing.rateDate !== rateDate ||
        !currencyCodePattern.test(fixing.baseCurrencyCode) ||
        !currencyCodePattern.test(fixing.quoteCurrencyCode) ||
        fixing.baseCurrencyCode === fixing.quoteCurrencyCode
      ) {
        throw new CurrencyRateSourceUnavailableError();
      }
    }
    const knownCurrencies = await this.repository.knownCurrencyCodes();
    const applicable = fixings.filter(
      (fixing) =>
        knownCurrencies.has(fixing.baseCurrencyCode) &&
        knownCurrencies.has(fixing.quoteCurrencyCode)
    );
    for (const fixing of applicable) {
      await this.repository.upsertRate({ ...fixing, source: "CBR" });
    }
    return { rateDate, source: "CBR", syncedCount: applicable.length };
  }

  async resolveRate(
    fromCurrencyCode: string,
    toCurrencyCode: string,
    onOrBefore: string
  ): Promise<{ rate: string; rateDate: string; source: string; direction: "DIRECT" | "INVERSE" } | null> {
    const from = fromCurrencyCode.trim().toUpperCase();
    const to = toCurrencyCode.trim().toUpperCase();
    if (from === to) {
      return null;
    }
    if (!isValidDate(onOrBefore)) {
      throw new InvalidCurrencyRateRequestError("Invalid rate lookup date.");
    }
    const direct = await this.repository.getLatestRate(from, to, onOrBefore);
    if (direct) {
      return {
        rate: direct.rate,
        rateDate: direct.rateDate,
        source: direct.source,
        direction: "DIRECT"
      };
    }
    const inverse = await this.repository.getLatestRate(to, from, onOrBefore);
    if (!inverse) {
      return null;
    }
    const invertedScaled = scaledDiv(scale, parseScaled(inverse.rate));
    return {
      rate: scaledToString(invertedScaled),
      rateDate: inverse.rateDate,
      source: inverse.source,
      direction: "INVERSE"
    };
  }
}
