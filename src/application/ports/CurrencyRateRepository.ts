import type {
  CurrencyRateListFilter,
  CurrencyRatePage,
  CurrencyRateRecord,
  CurrencyRateUpsertInput
} from "../currencyRates/CurrencyRateTypes.js";

export interface CurrencyRateRepository {
  upsertRate(input: CurrencyRateUpsertInput): Promise<CurrencyRateRecord>;
  knownCurrencyCodes(): Promise<ReadonlySet<string>>;
  getLatestRate(
    baseCurrencyCode: string,
    quoteCurrencyCode: string,
    onOrBefore: string
  ): Promise<CurrencyRateRecord | null>;
  listRates(filter: CurrencyRateListFilter): Promise<CurrencyRatePage>;
}
