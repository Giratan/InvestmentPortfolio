export interface CurrencyRateRecord {
  id: string;
  baseCurrencyCode: string;
  quoteCurrencyCode: string;
  rate: string;
  rateDate: string;
  source: string;
  createdAt: string;
}

export interface CurrencyRateUpsertInput {
  baseCurrencyCode: string;
  quoteCurrencyCode: string;
  rate: string;
  rateDate: string;
  source: string;
}

export interface ManualCurrencyRateInput {
  baseCurrencyCode: string;
  quoteCurrencyCode: string;
  rate: string;
  rateDate?: string;
}

export interface CurrencyRateListFilter {
  baseCurrencyCode?: string;
  quoteCurrencyCode?: string;
  from?: string;
  through?: string;
  limit?: number;
}

export interface CurrencyRatePage {
  items: readonly CurrencyRateRecord[];
}
