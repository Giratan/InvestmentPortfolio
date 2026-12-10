import { Prisma, PrismaClient } from "@prisma/client";
import type { PrivateHistoricalQuoteRepository } from "../../application/ports/PrivateHistoricalQuoteRepository.js";
import { QuoteAssetNotFoundError } from "../../application/quotes/QuoteErrors.js";
import type {
  HistoricalQuoteInput,
  HistoricalQuoteView,
  LatestQuoteView
} from "../../application/quotes/QuoteTypes.js";

const privateQuoteSelection = {
  id: true,
  assetId: true,
  tradeDate: true,
  openPrice: true,
  closePrice: true,
  highPrice: true,
  lowPrice: true,
  volume: true,
  createdAt: true
} satisfies Prisma.PrivateHistoricalQuoteSelect;

type PrivateQuoteRecord = Prisma.PrivateHistoricalQuoteGetPayload<{
  select: typeof privateQuoteSelection;
}>;

const userUploadSource = {
  id: "USER_UPLOAD",
  code: "USER_UPLOAD",
  name: "User-uploaded CSV",
  type: "USER_UPLOAD"
} as const;

function toDatabaseDate(tradeDate: string): Date {
  return new Date(`${tradeDate}T00:00:00.000Z`);
}

function toView(quote: PrivateQuoteRecord): HistoricalQuoteView {
  return {
    id: quote.id,
    assetId: quote.assetId,
    tradeDate: quote.tradeDate.toISOString().slice(0, 10),
    openPrice: quote.openPrice.toString(),
    closePrice: quote.closePrice.toString(),
    highPrice: quote.highPrice.toString(),
    lowPrice: quote.lowPrice.toString(),
    volume: quote.volume.toString(),
    createdAt: quote.createdAt,
    source: userUploadSource
  };
}

export class PrismaPrivateHistoricalQuoteRepository
implements PrivateHistoricalQuoteRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertForUserAsset(
    userId: string,
    assetId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]> {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      select: { id: true }
    });
    if (!asset) {
      throw new QuoteAssetNotFoundError();
    }

    try {
      const savedQuotes = await this.prisma.$transaction(
        quotes.map((quote) => {
          const tradeDate = toDatabaseDate(quote.tradeDate);
          const values = {
            openPrice: quote.openPrice,
            closePrice: quote.closePrice,
            highPrice: quote.highPrice,
            lowPrice: quote.lowPrice,
            volume: quote.volume
          };
          return this.prisma.privateHistoricalQuote.upsert({
            where: {
              userId_assetId_tradeDate: { userId, assetId, tradeDate }
            },
            create: { userId, assetId, tradeDate, ...values },
            update: values,
            select: privateQuoteSelection
          });
        })
      );
      return savedQuotes.map(toView).sort((left, right) =>
        left.tradeDate.localeCompare(right.tradeDate)
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2003" || error.code === "P2025")
      ) {
        throw new QuoteAssetNotFoundError();
      }
      throw error;
    }
  }

  async listForUserAssets(
    userId: string,
    assetIds: readonly string[],
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteView[]> {
    const uniqueAssetIds = [...new Set(assetIds)];
    if (uniqueAssetIds.length === 0) {
      return [];
    }
    const quotes = await this.prisma.privateHistoricalQuote.findMany({
      where: {
        userId,
        assetId: { in: uniqueAssetIds },
        tradeDate: {
          gte: toDatabaseDate(from),
          lte: toDatabaseDate(through)
        }
      },
      orderBy: [{ tradeDate: "asc" }, { assetId: "asc" }],
      select: privateQuoteSelection
    });
    return quotes.map(toView);
  }

  async listCoverageForUserAsset(
    userId: string,
    assetId: string,
    from: string,
    through: string
  ): Promise<readonly string[]> {
    const quotes = await this.prisma.privateHistoricalQuote.findMany({
      where: {
        userId,
        assetId,
        tradeDate: {
          gte: toDatabaseDate(from),
          lte: toDatabaseDate(through)
        }
      },
      orderBy: { tradeDate: "asc" },
      select: { tradeDate: true }
    });
    return [...new Set(quotes.map((quote) =>
      quote.tradeDate.toISOString().slice(0, 10)
    ))];
  }

  async listLatestForUserAssets(
    userId: string,
    assetIds: readonly string[]
  ): Promise<readonly LatestQuoteView[]> {
    const uniqueAssetIds = [...new Set(assetIds)];
    if (uniqueAssetIds.length === 0) {
      return [];
    }
    const grouped = await this.prisma.privateHistoricalQuote.groupBy({
      by: ["assetId"],
      where: { userId, assetId: { in: uniqueAssetIds } },
      _max: { tradeDate: true }
    });
    const latestDates = grouped
      .filter((entry) => entry._max.tradeDate !== null)
      .map((entry) => ({ assetId: entry.assetId, tradeDate: entry._max.tradeDate! }));
    if (latestDates.length === 0) {
      return [];
    }
    const quotes = await this.prisma.privateHistoricalQuote.findMany({
      where: {
        userId,
        OR: latestDates.map((entry) => ({
          assetId: entry.assetId,
          tradeDate: entry.tradeDate
        }))
      },
      orderBy: [{ assetId: "asc" }, { id: "asc" }],
      select: {
        assetId: true,
        tradeDate: true,
        closePrice: true
      }
    });
    const bestByAsset = new Map<string, (typeof quotes)[number]>();
    for (const quote of quotes) {
      if (!bestByAsset.has(quote.assetId)) {
        bestByAsset.set(quote.assetId, quote);
      }
    }
    return [...bestByAsset.values()].map((quote) => ({
      assetId: quote.assetId,
      tradeDate: quote.tradeDate.toISOString().slice(0, 10),
      closePrice: quote.closePrice.toString(),
      sourceCode: "USER_UPLOAD"
    }));
  }
}
