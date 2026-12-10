import { Prisma, PrismaClient } from "@prisma/client";
import type { MarketDataPollingRepository } from "../../application/ports/MarketDataPollingRepository.js";
import type {
  ActiveMarketAsset,
  MarketDataPollErrorCode,
  MarketDataProviderView,
  RealtimeQuoteObservation
} from "../../application/marketData/MarketDataTypes.js";
import { PrismaMarketDataProviderRepository } from "./PrismaMarketDataProviderRepository.js";

const activeAssetSelection = {
  id: true,
  ticker: true
} satisfies Prisma.AssetSelect;

export class PrismaMarketDataPollingRepository implements MarketDataPollingRepository {
  private readonly providers: PrismaMarketDataProviderRepository;

  constructor(private readonly prisma: PrismaClient) {
    this.providers = new PrismaMarketDataProviderRepository(prisma);
  }

  async claimDueProviders(now: Date): Promise<readonly MarketDataProviderView[]> {
    const dueProviders = await this.prisma.marketDataSource.findMany({
      where: {
        type: "PROVIDER",
        isEnabled: true,
        AND: [
          { OR: [{ nextPollAt: null }, { nextPollAt: { lte: now } }] },
          { OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lte: now } }] }
        ]
      },
      orderBy: [{ priority: "asc" }, { code: "asc" }],
      take: 1,
      select: { id: true }
    });
    const claimedProviders: MarketDataProviderView[] = [];

    for (const provider of dueProviders) {
      const pollLeaseUntil = new Date(now.getTime() + 45 * 60 * 1000);
      const claim = await this.prisma.marketDataSource.updateMany({
        where: {
          id: provider.id,
          type: "PROVIDER",
          isEnabled: true,
          AND: [
            { OR: [{ nextPollAt: null }, { nextPollAt: { lte: now } }] },
            { OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lte: now } }] }
          ]
        },
        data: { pollLeaseUntil }
      });
      if (claim.count === 1) {
        const claimed = await this.providers.findProviderById(provider.id);
        if (claimed) {
          claimedProviders.push(claimed);
        }
      }
    }

    return claimedProviders;
  }

  async listActiveAssets(limit: number): Promise<readonly ActiveMarketAsset[]> {
    return this.prisma.asset.findMany({
      where: { isActive: true },
      orderBy: [{ ticker: "asc" }, { id: "asc" }],
      take: limit,
      select: activeAssetSelection
    });
  }

  async finishProviderPoll(
    providerId: string,
    expectedUpdatedAt: Date,
    observations: readonly RealtimeQuoteObservation[],
    errorCode: MarketDataPollErrorCode | null,
    completedAt: Date
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const isSuccessful = errorCode === null;
      const provider = await transaction.marketDataSource.findFirst({
        where: { id: providerId, type: "PROVIDER" },
        select: { isEnabled: true, pollIntervalSeconds: true, updatedAt: true }
      });
      if (!provider) {
        throw new Error("Market data provider disappeared during polling.");
      }
      if (
        provider.updatedAt.getTime() !== expectedUpdatedAt.getTime() ||
        (isSuccessful && !provider.isEnabled)
      ) {
        return;
      }

      const status = await transaction.marketDataSource.updateMany({
        where: {
          id: providerId,
          type: "PROVIDER",
          updatedAt: expectedUpdatedAt,
          ...(isSuccessful ? { isEnabled: true } : {})
        },
        data: {
          lastPolledAt: completedAt,
          nextPollAt: new Date(completedAt.getTime() + provider.pollIntervalSeconds * 1000),
          lastErrorCode: errorCode,
          consecutiveFailures: isSuccessful ? 0 : { increment: 1 },
          ...(isSuccessful ? { lastSucceededAt: completedAt } : {}),
          pollLeaseUntil: null
        }
      });
      if (status.count !== 1) {
        throw new Error("Market data provider disappeared during polling.");
      }

      if (!isSuccessful) {
        return;
      }

      for (const observation of observations) {
        await transaction.realtimeQuote.upsert({
          where: {
            assetId_sourceId_observedAt: {
              assetId: observation.assetId,
              sourceId: providerId,
              observedAt: observation.observedAt
            }
          },
          create: {
            assetId: observation.assetId,
            sourceId: providerId,
            observedAt: observation.observedAt,
            lastPrice: observation.lastPrice,
            bidPrice: observation.bidPrice,
            askPrice: observation.askPrice
          },
          update: {
            lastPrice: observation.lastPrice,
            bidPrice: observation.bidPrice,
            askPrice: observation.askPrice
          }
        });
      }
    });
  }
}
