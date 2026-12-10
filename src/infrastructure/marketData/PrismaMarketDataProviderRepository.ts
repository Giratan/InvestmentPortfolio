import { Prisma, PrismaClient } from "@prisma/client";
import {
  DuplicateMarketDataProviderError,
  MarketDataProviderNotFoundError
} from "../../application/marketData/MarketDataErrors.js";
import {
  isRealtimeQuoteMappingProfile,
  type CreateMarketDataProviderInput,
  type MarketDataPollErrorCode,
  type MarketDataProviderView,
  type UpdateMarketDataProviderInput
} from "../../application/marketData/MarketDataTypes.js";
import type { MarketDataProviderRepository } from "../../application/ports/MarketDataProviderRepository.js";

const providerSelection = {
  id: true,
  code: true,
  name: true,
  type: true,
  endpointTemplate: true,
  authType: true,
  credentialEnvKey: true,
  credentialHeaderName: true,
  priority: true,
  pollIntervalSeconds: true,
  mappingProfile: true,
  isEnabled: true,
  nextPollAt: true,
  pollLeaseUntil: true,
  lastPolledAt: true,
  lastSucceededAt: true,
  lastErrorCode: true,
  consecutiveFailures: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.MarketDataSourceSelect;

type ProviderRecord = Prisma.MarketDataSourceGetPayload<{ select: typeof providerSelection }>;

function parsePollErrorCode(value: string | null): MarketDataPollErrorCode | null {
  switch (value) {
    case null:
      return null;
    case "ASSET_LIMIT_EXCEEDED":
    case "CONFIGURATION_ERROR":
    case "HTTP_ERROR":
    case "INVALID_RESPONSE":
    case "NETWORK_ERROR":
    case "PERSISTENCE_ERROR":
      return value;
    default:
      throw new Error("Stored provider poll error code is invalid.");
  }
}

function toJsonObject(
  profile: NonNullable<MarketDataProviderView["mappingProfile"]>
): Prisma.InputJsonObject {
  return {
    version: profile.version,
    recordPath: profile.recordPath,
    observedAtPath: profile.observedAtPath,
    lastPricePath: profile.lastPricePath,
    ...(profile.bidPricePath ? { bidPricePath: profile.bidPricePath } : {}),
    ...(profile.askPricePath ? { askPricePath: profile.askPricePath } : {}),
    ...(profile.historicalQuoteMapping
      ? {
          historicalQuoteMapping: {
            tradeDatePath: profile.historicalQuoteMapping.tradeDatePath,
            openPricePath: profile.historicalQuoteMapping.openPricePath,
            closePricePath: profile.historicalQuoteMapping.closePricePath,
            highPricePath: profile.historicalQuoteMapping.highPricePath,
            lowPricePath: profile.historicalQuoteMapping.lowPricePath,
            volumePath: profile.historicalQuoteMapping.volumePath
          }
        }
      : {})
  };
}

function toProviderView(source: ProviderRecord): MarketDataProviderView {
  if (source.type !== "PROVIDER" || source.endpointTemplate === null) {
    throw new Error("Stored provider configuration is incomplete.");
  }

  let mappingProfile: MarketDataProviderView["mappingProfile"] = null;
  if (source.mappingProfile !== null) {
    if (!isRealtimeQuoteMappingProfile(source.mappingProfile)) {
      throw new Error("Stored provider mapping profile is invalid.");
    }
    mappingProfile = source.mappingProfile;
  }
  return {
    id: source.id,
    code: source.code,
    name: source.name,
    endpointTemplate: source.endpointTemplate,
    authType: source.authType,
    credentialEnvKey: source.credentialEnvKey,
    credentialHeaderName: source.credentialHeaderName,
    priority: source.priority,
    pollIntervalSeconds: source.pollIntervalSeconds,
    mappingProfile,
    isEnabled: source.isEnabled,
    nextPollAt: source.nextPollAt,
    pollLeaseUntil: source.pollLeaseUntil,
    lastPolledAt: source.lastPolledAt,
    lastSucceededAt: source.lastSucceededAt,
    lastErrorCode: parsePollErrorCode(source.lastErrorCode),
    consecutiveFailures: source.consecutiveFailures,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt
  };
}

function mapCreateInput(
  input: CreateMarketDataProviderInput
): Prisma.MarketDataSourceCreateInput {
  return {
    code: input.code,
    name: input.name,
    type: "PROVIDER",
    endpointTemplate: input.endpointTemplate,
    authType: input.authType,
    credentialEnvKey: input.credentialEnvKey,
    credentialHeaderName: input.credentialHeaderName,
    priority: input.priority,
    pollIntervalSeconds: input.pollIntervalSeconds,
    mappingProfile: Prisma.DbNull
  };
}

function mapUpdateInput(
  input: UpdateMarketDataProviderInput
): Prisma.MarketDataSourceUpdateManyMutationInput {
  const data: Prisma.MarketDataSourceUpdateManyMutationInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.endpointTemplate !== undefined) data.endpointTemplate = input.endpointTemplate;
  if (input.authType !== undefined) data.authType = input.authType;
  if (input.credentialEnvKey !== undefined) data.credentialEnvKey = input.credentialEnvKey;
  if (input.credentialHeaderName !== undefined) {
    data.credentialHeaderName = input.credentialHeaderName;
  }
  if (input.priority !== undefined) data.priority = input.priority;
  if (input.pollIntervalSeconds !== undefined) {
    data.pollIntervalSeconds = input.pollIntervalSeconds;
  }
  if (input.isEnabled !== undefined) data.isEnabled = input.isEnabled;
  data.nextPollAt = new Date();
  data.pollLeaseUntil = null;
  if (input.mappingProfile !== undefined) {
    data.mappingProfile = input.mappingProfile === null
      ? Prisma.DbNull
      : toJsonObject(input.mappingProfile);
  }
  return data;
}

export class PrismaMarketDataProviderRepository implements MarketDataProviderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createProvider(
    input: CreateMarketDataProviderInput
  ): Promise<MarketDataProviderView> {
    try {
      const source = await this.prisma.marketDataSource.create({
        data: mapCreateInput(input),
        select: providerSelection
      });
      return toProviderView(source);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new DuplicateMarketDataProviderError();
      }
      throw error;
    }
  }

  async listProviders(): Promise<readonly MarketDataProviderView[]> {
    const sources = await this.prisma.marketDataSource.findMany({
      where: { type: "PROVIDER", endpointTemplate: { not: null } },
      orderBy: [{ priority: "asc" }, { code: "asc" }],
      select: providerSelection
    });
    return sources.map(toProviderView);
  }

  async findProviderById(id: string): Promise<MarketDataProviderView | null> {
    const source = await this.prisma.marketDataSource.findFirst({
      where: { id, type: "PROVIDER" },
      select: providerSelection
    });
    return source ? toProviderView(source) : null;
  }

  async updateProvider(
    id: string,
    input: UpdateMarketDataProviderInput
  ): Promise<MarketDataProviderView> {
    const result = await this.prisma.marketDataSource.updateMany({
      where: { id, type: "PROVIDER" },
      data: mapUpdateInput(input)
    });
    if (result.count === 0) {
      throw new MarketDataProviderNotFoundError();
    }
    const updated = await this.findProviderById(id);
    if (!updated) {
      throw new MarketDataProviderNotFoundError();
    }
    return updated;
  }
}
