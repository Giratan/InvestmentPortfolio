import { Prisma, PrismaClient } from "@prisma/client";
import { MarketDataProviderNotFoundError } from "../../application/marketData/MarketDataErrors.js";
import type { HistoricalQuoteRepository } from "../../application/ports/HistoricalQuoteRepository.js";
import { QuoteAssetNotFoundError } from "../../application/quotes/QuoteErrors.js";
import type {
  HistoricalQuoteCoverageEntry,
  HistoricalQuoteInput,
  HistoricalQuoteRange,
  HistoricalQuoteView,
  LatestQuoteView
} from "../../application/quotes/QuoteTypes.js";

const quoteSelection = {
  id: true,
  assetId: true,
  tradeDate: true,
  openPrice: true,
  closePrice: true,
  highPrice: true,
  lowPrice: true,
  volume: true,
  createdAt: true,
  source: {
    select: { id: true, code: true, name: true, type: true, priority: true }
  }
} satisfies Prisma.QuoteSelect;

function toView(quote: Prisma.QuoteGetPayload<{ select: typeof quoteSelection }>): HistoricalQuoteView {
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
    source: {
      id: quote.source.id,
      code: quote.source.code,
      name: quote.source.name,
      type: quote.source.type
    }
  };
}

function toDatabaseDate(tradeDate: string): Date {
  return new Date(`${tradeDate}T00:00:00.000Z`);
}

export class PrismaHistoricalQuoteRepository implements HistoricalQuoteRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertForAsset(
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

    const source = await this.prisma.marketDataSource.upsert({
      where: { code: "ADMIN_IMPORT" },
      create: {
        code: "ADMIN_IMPORT",
        name: "Administrator import",
        type: "ADMIN_IMPORT",
        isEnabled: true
      },
      update: {}
    });

    try {
      return await this.upsertWithSourceId(asset.id, source.id, quotes);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new QuoteAssetNotFoundError();
      }

      throw error;
    }
  }

  async upsertForAssetWithSource(
    assetId: string,
    sourceId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]> {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      select: { id: true }
    });
    if (!asset) {
      throw new QuoteAssetNotFoundError();
    }

    const source = await this.prisma.marketDataSource.findFirst({
      where: { id: sourceId, type: "PROVIDER", isEnabled: true },
      select: { id: true }
    });
    if (!source) {
      throw new MarketDataProviderNotFoundError();
    }

    try {
      return await this.upsertWithSourceId(asset.id, source.id, quotes);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new QuoteAssetNotFoundError();
      }

      throw error;
    }
  }

  private async upsertWithSourceId(
    assetId: string,
    sourceId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]> {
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
        return this.prisma.quote.upsert({
          where: { assetId_tradeDate_sourceId: { assetId, tradeDate, sourceId } },
          create: { assetId, sourceId, tradeDate, ...values },
          update: values,
          select: quoteSelection
        });
      })
    );
    return savedQuotes.map(toView).sort((left, right) =>
      left.tradeDate.localeCompare(right.tradeDate)
    );
  }

  async listForAsset(range: HistoricalQuoteRange): Promise<readonly HistoricalQuoteView[]> {
    return this.listForAssets([range.assetId], range.from, range.through);
  }

  async listForAssets(
    assetIds: readonly string[],
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteView[]> {
    const uniqueAssetIds = [...new Set(assetIds)];
    if (uniqueAssetIds.length === 0) {
      return [];
    }
    const existingAssets = await this.prisma.asset.findMany({
      where: { id: { in: uniqueAssetIds } },
      select: { id: true }
    });
    if (existingAssets.length !== uniqueAssetIds.length) {
      throw new QuoteAssetNotFoundError();
    }
    const quotes = await this.prisma.quote.findMany({
      where: {
        assetId: { in: uniqueAssetIds },
        source: { isEnabled: true },
        tradeDate: {
          gte: toDatabaseDate(from),
          lte: toDatabaseDate(through)
        }
      },
      orderBy: { tradeDate: "asc" },
      select: quoteSelection
    });
    quotes.sort((left, right) =>
      left.tradeDate.getTime() - right.tradeDate.getTime() ||
      left.assetId.localeCompare(right.assetId) ||
      left.source.priority - right.source.priority ||
      left.source.code.localeCompare(right.source.code)
    );
    const preferredByAsset = new Map<string, Map<string, HistoricalQuoteView>>();
    for (const quote of quotes) {
      const view = toView(quote);
      let preferredByDate = preferredByAsset.get(view.assetId);
      if (!preferredByDate) {
        preferredByDate = new Map();
        preferredByAsset.set(view.assetId, preferredByDate);
      }
      if (!preferredByDate.has(view.tradeDate)) {
        preferredByDate.set(view.tradeDate, view);
      }
    }

    return [...preferredByAsset.values()]
      .flatMap((quotesByDate) => [...quotesByDate.values()])
      .sort((left, right) =>
        left.tradeDate.localeCompare(right.tradeDate) ||
        left.assetId.localeCompare(right.assetId)
      );
  }

  async listCoverageForAsset(
    assetId: string,
    from: string,
    through: string
  ): Promise<readonly HistoricalQuoteCoverageEntry[]> {
    const quotes = await this.prisma.quote.findMany({
      where: {
        assetId,
        source: { isEnabled: true },
        tradeDate: {
          gte: toDatabaseDate(from),
          lte: toDatabaseDate(through)
        }
      },
      orderBy: { tradeDate: "asc" },
      select: {
        tradeDate: true,
        sourceId: true,
        source: { select: { code: true, type: true } }
      }
    });
    return quotes.map((quote) => ({
      tradeDate: quote.tradeDate.toISOString().slice(0, 10),
      sourceId: quote.sourceId,
      sourceCode: quote.source.code,
      sourceType: quote.source.type as "ADMIN_IMPORT" | "PROVIDER"
    }));
  }

  async listLatestForAssets(
    assetIds: readonly string[]
  ): Promise<readonly LatestQuoteView[]> {
    const uniqueAssetIds = [...new Set(assetIds)];
    if (uniqueAssetIds.length === 0) {
      return [];
    }
    const grouped = await this.prisma.quote.groupBy({
      by: ["assetId"],
      where: {
        assetId: { in: uniqueAssetIds },
        source: { isEnabled: true }
      },
      _max: { tradeDate: true }
    });
    const latestDates = grouped
      .filter((entry) => entry._max.tradeDate !== null)
      .map((entry) => ({ assetId: entry.assetId, tradeDate: entry._max.tradeDate! }));
    if (latestDates.length === 0) {
      return [];
    }
    const quotes = await this.prisma.quote.findMany({
      where: {
        OR: latestDates.map((entry) => ({
          assetId: entry.assetId,
          tradeDate: entry.tradeDate
        })),
        source: { isEnabled: true }
      },
      orderBy: [
        { assetId: "asc" },
        { source: { priority: "asc" } },
        { source: { code: "asc" } },
        { id: "asc" }
      ],
      select: {
        assetId: true,
        tradeDate: true,
        closePrice: true,
        source: { select: { code: true } }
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
      sourceCode: quote.source.code
    }));
  }
}
