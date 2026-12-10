import type { MarketDataProviderView } from "../../application/marketData/MarketDataTypes.js";
import { MarketDataFetchError } from "../../application/marketData/MarketDataFetchError.js";
import type { RealtimeMarketDataFetcher } from "../../application/ports/RealtimeMarketDataFetcher.js";
import {
  assertSafeMarketDataUrl,
  requestMarketDataJson
} from "./marketDataHttp.js";

export { isPublicInternetAddress, safePublicLookup } from "./marketDataHttp.js";

function createRequestUrl(provider: MarketDataProviderView, ticker: string): URL {
  if (!provider.endpointTemplate.includes("{ticker}")) {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  const template = provider.endpointTemplate.replaceAll("{ticker}", encodeURIComponent(ticker));
  if (/[{}]/.test(template)) {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  let url: URL;
  try {
    url = new URL(template);
  } catch {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
  assertSafeMarketDataUrl(url);
  return url;
}

export class HttpsRealtimeMarketDataFetcher implements RealtimeMarketDataFetcher {
  async fetch(provider: MarketDataProviderView, ticker: string): Promise<unknown> {
    return requestMarketDataJson(provider, createRequestUrl(provider, ticker));
  }
}
