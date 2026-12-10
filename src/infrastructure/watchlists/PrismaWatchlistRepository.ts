import { Prisma, PrismaClient } from "@prisma/client";
import type { WatchlistRepository } from "../../application/ports/WatchlistRepository.js";
import type {
  WatchlistInput,
  WatchlistItemInput,
  WatchlistItemView,
  WatchlistView
} from "../../application/watchlists/WatchlistTypes.js";

const itemSelect = {
  id: true,
  assetId: true,
  note: true,
  createdAt: true,
  asset: { select: { id: true, ticker: true, name: true, currency: { select: { code: true } } } }
} satisfies Prisma.WatchlistItemSelect;

const watchlistSelect = {
  id: true,
  name: true,
  createdAt: true,
  updatedAt: true,
  items: { orderBy: { createdAt: "asc" }, select: itemSelect }
} satisfies Prisma.WatchlistSelect;

type ItemRecord = Prisma.WatchlistItemGetPayload<{ select: typeof itemSelect }>;
type WatchlistRecord = Prisma.WatchlistGetPayload<{ select: typeof watchlistSelect }>;

function toItemView(record: ItemRecord): WatchlistItemView {
  return {
    id: record.id,
    assetId: record.assetId,
    ticker: record.asset.ticker,
    name: record.asset.name,
    currencyCode: record.asset.currency.code,
    ...(record.note ? { note: record.note } : {}),
    createdAt: record.createdAt.toISOString()
  };
}

function toView(record: WatchlistRecord): WatchlistView {
  return {
    id: record.id,
    name: record.name,
    items: record.items.map(toItemView),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString()
  };
}

export class PrismaWatchlistRepository implements WatchlistRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listForUser(userId: string): Promise<readonly WatchlistView[]> {
    const records = await this.prisma.watchlist.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: watchlistSelect
    });
    return records.map(toView);
  }

  async findOwnedBy(userId: string, watchlistId: string): Promise<WatchlistView | null> {
    const record = await this.prisma.watchlist.findFirst({
      where: { id: watchlistId, userId },
      select: watchlistSelect
    });
    return record ? toView(record) : null;
  }

  async create(userId: string, input: WatchlistInput): Promise<WatchlistView> {
    const record = await this.prisma.watchlist.create({
      data: { user: { connect: { id: userId } }, name: input.name },
      select: watchlistSelect
    });
    return toView(record);
  }

  async update(userId: string, watchlistId: string, input: WatchlistInput): Promise<WatchlistView | null> {
    const existing = await this.prisma.watchlist.findFirst({ where: { id: watchlistId, userId } });
    if (!existing) {
      return null;
    }
    const record = await this.prisma.watchlist.update({
      where: { id: watchlistId },
      data: { name: input.name },
      select: watchlistSelect
    });
    return toView(record);
  }

  async delete(userId: string, watchlistId: string): Promise<boolean> {
    const result = await this.prisma.watchlist.deleteMany({ where: { id: watchlistId, userId } });
    return result.count > 0;
  }

  async addItem(
    userId: string,
    watchlistId: string,
    input: WatchlistItemInput
  ): Promise<WatchlistItemView | null> {
    const watchlist = await this.prisma.watchlist.findFirst({ where: { id: watchlistId, userId } });
    if (!watchlist) {
      return null;
    }
    const record = await this.prisma.watchlistItem.upsert({
      where: { watchlistId_assetId: { watchlistId, assetId: input.assetId } },
      create: {
        watchlist: { connect: { id: watchlistId } },
        asset: { connect: { id: input.assetId } },
        ...(input.note ? { note: input.note } : {})
      },
      update: input.note === undefined ? {} : { note: input.note },
      select: itemSelect
    });
    return toItemView(record);
  }

  async removeItem(userId: string, watchlistId: string, itemId: string): Promise<boolean> {
    const result = await this.prisma.watchlistItem.deleteMany({
      where: { id: itemId, watchlistId, watchlist: { userId } }
    });
    return result.count > 0;
  }
}
