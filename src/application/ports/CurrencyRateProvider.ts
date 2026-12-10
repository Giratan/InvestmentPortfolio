export interface CurrencyRateFixingInput {
  baseCurrencyCode: string;
  quoteCurrencyCode: string;
  rate: string;
  rateDate: string;
}

export interface CurrencyRateProvider {
  fetchFixings(rateDate: string): Promise<readonly CurrencyRateFixingInput[]>;
}
