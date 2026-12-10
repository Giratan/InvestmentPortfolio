import { isIP } from "node:net";
import type { MarketDataMappingAssistant } from "../ports/MarketDataMappingAssistant.js";
import type { MarketDataProviderRepository } from "../ports/MarketDataProviderRepository.js";
import {
  InvalidMarketDataProviderError,
  MarketDataProviderNotFoundError
} from "./MarketDataErrors.js";
import {
  isRealtimeQuoteMappingProfile,
  type CreateMarketDataProviderInput,
  type MarketDataMappingSuggestion,
  type MarketDataProviderView,
  type UpdateMarketDataProviderInput
} from "./MarketDataTypes.js";

interface ProviderConfiguration {
  endpointTemplate: string;
  authType: CreateMarketDataProviderInput["authType"];
  credentialEnvKey: string | null;
  credentialHeaderName: string | null;
  priority: number;
  pollIntervalSeconds: number;
  mappingProfile: MarketDataProviderView["mappingProfile"];
  isEnabled: boolean;
}

function isValidEndpointTemplate(template: string): boolean {
  if (!template.includes("{ticker}")) {
    return false;
  }
  const withoutPlaceholders = template
    .replaceAll("{ticker}", "SAMPLE")
    .replaceAll("{from}", "2024-01-01")
    .replaceAll("{through}", "2024-01-31");
  if (/[{}]/.test(withoutPlaceholders)) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(withoutPlaceholders);
  } catch {
    return false;
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  const secretQueryParameters = new Set([
    "accesskey",
    "accesstoken",
    "apikey",
    "auth",
    "authtoken",
    "authorization",
    "clientpassword",
    "clientsecret",
    "key",
    "password",
    "secret",
    "secretkey",
    "signature",
    "token"
  ]);
  const hasSecretQueryParameter = Array.from(url.searchParams.keys()).some((key) =>
    secretQueryParameters.has(key.toLowerCase().replace(/[-_]/g, ""))
  );
  return url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.hash &&
    !isIP(hostname) &&
    hostname !== "localhost" &&
    !hostname.endsWith(".localhost") &&
    !hostname.endsWith(".local") &&
    !hostname.endsWith(".internal") &&
    hostname !== "host.docker.internal" &&
    !hasSecretQueryParameter;
}

function isValidEnvironmentKey(value: string): boolean {
  return /^[A-Z_][A-Z0-9_]{0,190}$/.test(value);
}

function isValidHeaderName(value: string): boolean {
  const forbiddenHeaders = new Set([
    "connection",
    "content-length",
    "cookie",
    "host",
    "keep-alive",
    "proxy-authorization",
    "set-cookie",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade"
  ]);
  return /^[A-Za-z0-9-]{1,64}$/.test(value) &&
    !forbiddenHeaders.has(value.toLowerCase());
}

function validateProviderConfiguration(configuration: ProviderConfiguration): void {
  if (
    !isValidEndpointTemplate(configuration.endpointTemplate) ||
    !Number.isInteger(configuration.priority) ||
    configuration.priority < 1 ||
    configuration.priority > 10_000 ||
    !Number.isInteger(configuration.pollIntervalSeconds) ||
    configuration.pollIntervalSeconds < 10 ||
    configuration.pollIntervalSeconds > 86_400
  ) {
    throw new InvalidMarketDataProviderError();
  }

  if (configuration.authType === "NONE") {
    if (configuration.credentialEnvKey || configuration.credentialHeaderName) {
      throw new InvalidMarketDataProviderError();
    }
    return;
  }

  if (
    !configuration.credentialEnvKey ||
    !isValidEnvironmentKey(configuration.credentialEnvKey)
  ) {
    throw new InvalidMarketDataProviderError();
  }

  if (configuration.authType === "BEARER_TOKEN_ENV") {
    if (configuration.credentialHeaderName) {
      throw new InvalidMarketDataProviderError();
    }
    return;
  }

  if (configuration.authType === "API_KEY_QUERY_ENV") {
    if (
      !configuration.credentialHeaderName ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(configuration.credentialHeaderName)
    ) {
      throw new InvalidMarketDataProviderError();
    }
    return;
  }

  if (
    configuration.authType !== "API_KEY_HEADER_ENV" ||
    !configuration.credentialHeaderName ||
    !isValidHeaderName(configuration.credentialHeaderName)
  ) {
    throw new InvalidMarketDataProviderError();
  }
}

function normalizeOptional(value: string | undefined | null): string | null {
  return value?.trim() || null;
}

export class MarketDataProviderService {
  constructor(
    private readonly providers: MarketDataProviderRepository,
    private readonly mappingAssistant: MarketDataMappingAssistant
  ) {}

  listProviders(): Promise<readonly MarketDataProviderView[]> {
    return this.providers.listProviders();
  }

  async createProvider(
    input: CreateMarketDataProviderInput
  ): Promise<MarketDataProviderView> {
    const normalized: CreateMarketDataProviderInput = {
      ...input,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      endpointTemplate: input.endpointTemplate.trim(),
      credentialEnvKey: normalizeOptional(input.credentialEnvKey) ?? undefined,
      credentialHeaderName: normalizeOptional(input.credentialHeaderName) ?? undefined
    };
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(normalized.code) || !normalized.name) {
      throw new InvalidMarketDataProviderError();
    }

    validateProviderConfiguration({
      endpointTemplate: normalized.endpointTemplate,
      authType: normalized.authType,
      credentialEnvKey: normalized.credentialEnvKey ?? null,
      credentialHeaderName: normalized.credentialHeaderName ?? null,
      priority: normalized.priority,
      pollIntervalSeconds: normalized.pollIntervalSeconds,
      mappingProfile: null,
      isEnabled: false
    });

    return this.providers.createProvider(normalized);
  }

  async updateProvider(
    id: string,
    input: UpdateMarketDataProviderInput
  ): Promise<MarketDataProviderView> {
    const current = await this.providers.findProviderById(id);
    if (!current) {
      throw new MarketDataProviderNotFoundError();
    }

    if (Object.keys(input).length === 0) {
      throw new InvalidMarketDataProviderError();
    }

    const name = input.name === undefined ? current.name : input.name.trim();
    if (!name || name.length > 191) {
      throw new InvalidMarketDataProviderError();
    }

    const merged = {
      endpointTemplate: input.endpointTemplate?.trim() ?? current.endpointTemplate,
      authType: input.authType ?? current.authType,
      credentialEnvKey: input.credentialEnvKey === undefined
        ? current.credentialEnvKey
        : normalizeOptional(input.credentialEnvKey),
      credentialHeaderName: input.credentialHeaderName === undefined
        ? current.credentialHeaderName
        : normalizeOptional(input.credentialHeaderName),
      priority: input.priority ?? current.priority,
      pollIntervalSeconds: input.pollIntervalSeconds ?? current.pollIntervalSeconds,
      mappingProfile: input.mappingProfile === undefined
        ? current.mappingProfile
        : input.mappingProfile,
      isEnabled: input.isEnabled ?? current.isEnabled
    };

    validateProviderConfiguration(merged);
    if (
      merged.mappingProfile !== null &&
      !isRealtimeQuoteMappingProfile(merged.mappingProfile)
    ) {
      throw new InvalidMarketDataProviderError();
    }
    if (merged.isEnabled && !merged.mappingProfile) {
      throw new InvalidMarketDataProviderError();
    }
    if (
      merged.isEnabled &&
      merged.credentialEnvKey &&
      !process.env[merged.credentialEnvKey]?.trim()
    ) {
      throw new InvalidMarketDataProviderError();
    }

    return this.providers.updateProvider(id, {
      ...input,
      name,
      endpointTemplate: merged.endpointTemplate,
      credentialEnvKey: merged.credentialEnvKey,
      credentialHeaderName: merged.credentialHeaderName,
      mappingProfile: merged.mappingProfile
    });
  }

  async suggestRealtimeMapping(
    id: string,
    sample: unknown
  ): Promise<MarketDataMappingSuggestion> {
    if (!await this.providers.findProviderById(id)) {
      throw new MarketDataProviderNotFoundError();
    }

    const serialized = JSON.stringify(sample);
    if (!serialized || serialized.length > 100_000) {
      throw new InvalidMarketDataProviderError();
    }
    return this.mappingAssistant.suggestRealtimeQuoteMapping(sample);
  }
}
