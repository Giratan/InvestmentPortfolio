import assert from "node:assert/strict";
import { test } from "node:test";
import { CurrencyRateService } from "../src/application/currencyRates/CurrencyRateService.js";
import { CurrencyRateSourceUnavailableError } from "../src/application/currencyRates/CurrencyRateErrors.js";
import type { CurrencyRateRepository } from "../src/application/ports/CurrencyRateRepository.js";
import type {
  CurrencyRateListFilter,
  CurrencyRatePage,
  CurrencyRateRecord,
  CurrencyRateUpsertInput
} from "../src/application/currencyRates/CurrencyRateTypes.js";
import type { CurrencyRateFixingInput } from "../src/application/ports/CurrencyRateProvider.js";
import { parseCbrDailyJson } from "../src/infrastructure/currencyRates/CbrCurrencyRateProvider.js";

class InMemoryCurrencyRateRepository implements CurrencyRateRepository {
  readonly rates = new Map<string, CurrencyRateRecord>();
  readonly knownCodes = new Set(["USD", "EUR", "RUB"]);
  private sequence = 0;

  async knownCurrencyCodes(): Promise<ReadonlySet<string>> {
    return this.knownCodes;
  }

  async upsertRate(input: CurrencyRateUpsertInput): Promise<CurrencyRateRecord> {
    const key = `${input.baseCurrencyCode}/${input.quoteCurrencyCode}/${input.rateDate}/${input.source}`;
    const existing = this.rates.get(key);
    const record: CurrencyRateRecord = {
      id: existing?.id ?? `rate-${++this.sequence}`,
      baseCurrencyCode: input.baseCurrencyCode,
      quoteCurrencyCode: input.quoteCurrencyCode,
      rate: input.rate,
      rateDate: input.rateDate,
      source: input.source,
      createdAt: "2026-12-10T00:00:00.000Z"
    };
    this.rates.set(key, record);
    return record;
  }

  async getLatestRate(
    baseCurrencyCode: string,
    quoteCurrencyCode: string,
    onOrBefore: string
  ): Promise<CurrencyRateRecord | null> {
    const candidates = [...this.rates.values()]
      .filter((rate) =>
        rate.baseCurrencyCode === baseCurrencyCode &&
        rate.quoteCurrencyCode === quoteCurrencyCode &&
        rate.rateDate <= onOrBefore
      )
      .sort((a, b) => b.rateDate.localeCompare(a.rateDate));
    return candidates[0] ?? null;
  }

  async listRates(filter: CurrencyRateListFilter): Promise<CurrencyRatePage> {
    const items = [...this.rates.values()]
      .filter((rate) =>
        (!filter.baseCurrencyCode || rate.baseCurrencyCode === filter.baseCurrencyCode) &&
        (!filter.quoteCurrencyCode || rate.quoteCurrencyCode === filter.quoteCurrencyCode) &&
        (!filter.from || rate.rateDate >= filter.from) &&
        (!filter.through || rate.rateDate <= filter.through)
      )
      .slice(0, filter.limit ?? 100);
    return { items };
  }
}

const sampleCbrPayload = {
  Date: "2026-12-10T11:30:00+03:00",
  Valute: {
    USD: { CharCode: "USD", Nominal: 1, Value: 92.4567, Name: "Доллар США" },
    EUR: { CharCode: "EUR", Nominal: 1, Value: 101.2345, Name: "Евро" },
    JPY: { CharCode: "JPY", Nominal: 100, Value: 61.5, Name: "Иена" },
    BAD: { CharCode: "BAD", Nominal: 0, Value: 10, Name: "Broken" },
    X: { CharCode: "X", Nominal: 1, Value: 5, Name: "Too short" }
  }
};

test("parseCbrDailyJson converts nominal-based values into per-unit RUB fixings", () => {
  const fixings = parseCbrDailyJson(sampleCbrPayload, "2026-12-10");
  const byBase = new Map(fixings.map((fixing) => [fixing.baseCurrencyCode, fixing]));
  assert.equal(byBase.size, 3);
  assert.equal(byBase.get("USD")?.rate, "92.4567");
  assert.equal(byBase.get("EUR")?.rate, "101.2345");
  assert.equal(byBase.get("JPY")?.rate, "0.615");
  assert.ok(fixings.every((fixing) => fixing.quoteCurrencyCode === "RUB"));
  assert.ok(fixings.every((fixing) => fixing.rateDate === "2026-12-10"));
});

test("parseCbrDailyJson rejects malformed payloads", () => {
  assert.throws(() => parseCbrDailyJson(null, "2026-12-10"), /INVALID_RESPONSE|CurrencyRateSourceError/);
  assert.throws(() => parseCbrDailyJson({ Valute: {} }, "2026-12-10"), /INVALID_RESPONSE|CurrencyRateSourceError/);
});

test("syncOfficialRates upserts provider fixings with CBR provenance", async () => {
  const repository = new InMemoryCurrencyRateRepository();
  const fixings: CurrencyRateFixingInput[] = [
    { baseCurrencyCode: "USD", quoteCurrencyCode: "RUB", rate: "92.5", rateDate: "2026-12-10" },
    { baseCurrencyCode: "EUR", quoteCurrencyCode: "RUB", rate: "101.1", rateDate: "2026-12-10" },
    { baseCurrencyCode: "JPY", quoteCurrencyCode: "RUB", rate: "0.62", rateDate: "2026-12-10" }
  ];
  const service = new CurrencyRateService(
    repository,
    () => new Date("2026-12-10T12:00:00.000Z"),
    { fetchFixings: async () => fixings }
  );

  const result = await service.syncOfficialRates();
  assert.equal(result.source, "CBR");
  assert.equal(result.rateDate, "2026-12-10");
  assert.equal(result.syncedCount, 2);
  assert.equal(repository.rates.size, 2);
  assert.equal(
    [...repository.rates.values()].every((rate) => rate.source === "CBR"),
    true
  );

  const resolved = await service.resolveRate("USD", "RUB", "2026-12-10");
  assert.equal(resolved?.rate, "92.5");
  assert.equal(resolved?.direction, "DIRECT");
});

test("syncOfficialRates fails closed without provider or on bad fixings", async () => {
  const repository = new InMemoryCurrencyRateRepository();
  const noProvider = new CurrencyRateService(repository, () => new Date("2026-12-10T00:00:00.000Z"));
  await assert.rejects(() => noProvider.syncOfficialRates(), CurrencyRateSourceUnavailableError);

  const badProvider = new CurrencyRateService(
    repository,
    () => new Date("2026-12-10T00:00:00.000Z"),
    {
      fetchFixings: async () => [
        { baseCurrencyCode: "USD", quoteCurrencyCode: "RUB", rate: "0", rateDate: "2026-12-10" }
      ]
    }
  );
  await assert.rejects(() => badProvider.syncOfficialRates(), CurrencyRateSourceUnavailableError);

  const throwingProvider = new CurrencyRateService(
    repository,
    () => new Date("2026-12-10T00:00:00.000Z"),
    { fetchFixings: async () => { throw new Error("network"); } }
  );
  await assert.rejects(() => throwingProvider.syncOfficialRates(), CurrencyRateSourceUnavailableError);
});
