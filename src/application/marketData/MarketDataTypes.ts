export type MarketDataAuthType =
  | "NONE"
  | "BEARER_TOKEN_ENV"
  | "API_KEY_HEADER_ENV"
  | "API_KEY_QUERY_ENV";

export type JsonPathSegment = string | number;
export type RealtimeQuoteField = "observedAt" | "lastPrice" | "bidPrice" | "askPrice";
export type MarketDataPollErrorCode =
  | "ASSET_LIMIT_EXCEEDED"
  | "CONFIGURATION_ERROR"
  | "HTTP_ERROR"
  | "INVALID_RESPONSE"
  | "NETWORK_ERROR"
  | "PERSISTENCE_ERROR";

export interface ActiveMarketAsset {
  id: string;
  ticker: string;
}

export interface RealtimeQuoteObservation {
  assetId: string;
  observedAt: Date;
  lastPrice: string;
  bidPrice?: string;
  askPrice?: string;
}

export interface HistoricalQuoteMappingProfile {
  tradeDatePath: JsonPathSegment[];
  openPricePath: JsonPathSegment[];
  closePricePath: JsonPathSegment[];
  highPricePath: JsonPathSegment[];
  lowPricePath: JsonPathSegment[];
  volumePath: JsonPathSegment[];
}

export interface RealtimeQuoteMappingProfile {
  version: 1;
  recordPath: JsonPathSegment[];
  observedAtPath: JsonPathSegment[];
  lastPricePath: JsonPathSegment[];
  bidPricePath?: JsonPathSegment[];
  askPricePath?: JsonPathSegment[];
  historicalQuoteMapping?: HistoricalQuoteMappingProfile;
}

export interface MarketDataMappingCandidate {
  recordPath: JsonPathSegment[];
  fields: Partial<Record<RealtimeQuoteField, JsonPathSegment[]>>;
  ambiguousFields: Partial<Record<RealtimeQuoteField, JsonPathSegment[][]>>;
  missingRequiredFields: Array<"observedAt" | "lastPrice">;
}

export interface MarketDataMappingSuggestion {
  engine: "deterministic" | "ollama";
  administratorApprovalRequired: true;
  candidates: MarketDataMappingCandidate[];
}

export interface CreateMarketDataProviderInput {
  code: string;
  name: string;
  endpointTemplate: string;
  authType: MarketDataAuthType;
  credentialEnvKey?: string;
  credentialHeaderName?: string;
  priority: number;
  pollIntervalSeconds: number;
}

export interface UpdateMarketDataProviderInput {
  name?: string;
  endpointTemplate?: string;
  authType?: MarketDataAuthType;
  credentialEnvKey?: string | null;
  credentialHeaderName?: string | null;
  priority?: number;
  pollIntervalSeconds?: number;
  mappingProfile?: RealtimeQuoteMappingProfile | null;
  isEnabled?: boolean;
}

export interface MarketDataProviderView {
  id: string;
  code: string;
  name: string;
  endpointTemplate: string;
  authType: MarketDataAuthType;
  credentialEnvKey: string | null;
  credentialHeaderName: string | null;
  priority: number;
  pollIntervalSeconds: number;
  mappingProfile: RealtimeQuoteMappingProfile | null;
  isEnabled: boolean;
  nextPollAt: Date | null;
  pollLeaseUntil: Date | null;
  lastPolledAt: Date | null;
  lastSucceededAt: Date | null;
  lastErrorCode: MarketDataPollErrorCode | null;
  consecutiveFailures: number;
  createdAt: Date;
  updatedAt: Date;
}

export function isRealtimeQuoteMappingProfile(
  value: unknown
): value is RealtimeQuoteMappingProfile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const profile = value as Record<string, unknown>;
  const allowedKeys = new Set([
    "version",
    "recordPath",
    "observedAtPath",
    "lastPricePath",
    "bidPricePath",
    "askPricePath",
    "historicalQuoteMapping"
  ]);
  if (Object.keys(profile).some((key) => !allowedKeys.has(key))) {
    return false;
  }

  const isPath = (path: unknown, allowEmpty: boolean): path is JsonPathSegment[] =>
    Array.isArray(path) &&
    (allowEmpty || path.length > 0) &&
    path.every((segment) =>
      typeof segment === "string"
        ? segment.length > 0 && segment.length <= 128
        : Number.isInteger(segment) && segment >= 0 && segment <= 100_000
    );

  return profile.version === 1 &&
    isPath(profile.recordPath, true) &&
    isPath(profile.observedAtPath, false) &&
    isPath(profile.lastPricePath, false) &&
    (profile.bidPricePath === undefined || isPath(profile.bidPricePath, false)) &&
    (profile.askPricePath === undefined || isPath(profile.askPricePath, false)) &&
    (profile.historicalQuoteMapping === undefined ||
      isHistoricalQuoteMappingProfile(profile.historicalQuoteMapping));
}

export function isHistoricalQuoteMappingProfile(
  value: unknown
): value is HistoricalQuoteMappingProfile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const mapping = value as Record<string, unknown>;
  const allowedKeys = new Set([
    "tradeDatePath",
    "openPricePath",
    "closePricePath",
    "highPricePath",
    "lowPricePath",
    "volumePath"
  ]);
  if (Object.keys(mapping).some((key) => !allowedKeys.has(key))) {
    return false;
  }

  const isPath = (path: unknown): path is JsonPathSegment[] =>
    Array.isArray(path) &&
    path.length > 0 &&
    path.length <= 16 &&
    path.every((segment) =>
      typeof segment === "string"
        ? segment.length > 0 && segment.length <= 128
        : Number.isInteger(segment) && segment >= 0 && segment <= 100_000
    );

  return isPath(mapping.tradeDatePath) &&
    isPath(mapping.openPricePath) &&
    isPath(mapping.closePricePath) &&
    isPath(mapping.highPricePath) &&
    isPath(mapping.lowPricePath) &&
    isPath(mapping.volumePath);
}
