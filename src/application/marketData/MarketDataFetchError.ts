import type { MarketDataPollErrorCode } from "./MarketDataTypes.js";

type FetchErrorCode = Extract<
  MarketDataPollErrorCode,
  "CONFIGURATION_ERROR" | "HTTP_ERROR" | "INVALID_RESPONSE" | "NETWORK_ERROR"
>;

export class MarketDataFetchError extends Error {
  constructor(readonly code: FetchErrorCode) {
    super(code);
    this.name = "MarketDataFetchError";
  }
}
