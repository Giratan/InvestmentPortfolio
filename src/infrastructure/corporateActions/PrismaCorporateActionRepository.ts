import { Prisma, PrismaClient } from "@prisma/client";
import type { CorporateActionRepository } from "../../application/ports/CorporateActionRepository.js";
import type {
  CorporateActionInput,
  CorporateActionListFilter,
  CorporateActionPage,
  CorporateActionView
} from "../../application/corporateActions/CorporateActionTypes.js";

const select = {
  id: true,
  assetId: true,
  type: true,
  amountPerShare: true,
  splitRatio: true,
  exDate: true,
  payDate: true,
  source: true,
  createdAt: true,
  asset: { select: { id: true, ticker: true, name: true } }
} satisfies Prisma.CorporateActionSelect;

type Record = Prisma.CorporateActionGetPayload<{ select: typeof select }>;

function toDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function toView(record: Record): CorporateActionView {
  return {
    id: record.id,
    assetId: record.assetId,
    asset: record.asset,
    type: record.type,
    amountPerShare: record.amountPerShare?.toString(),
    splitRatio: record.splitRatio?.toString(),
    exDate: dateToString(record.exDate),
    payDate: record.payDate ? dateToString(record.payDate) : undefined,
    source: record.source,
    createdAt: record.createdAt.toISOString()
  };
}

export class PrismaCorporateActionRepository implements CorporateActionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CorporateActionInput & { source: string }): Promise<CorporateActionView> {
    const record = await this.prisma.corporateAction.create({
      data: {
        asset: { connect: { id: input.assetId } },
        type: input.type,
        amountPerShare: input.amountPerShare === undefined ? null : new Prisma.Decimal(input.amountPerShare),
        splitRatio: input.splitRatio === undefined ? null : new Prisma.Decimal(input.splitRatio),
        exDate: toDate(input.exDate),
        payDate: input.payDate === undefined ? null : toDate(input.payDate),
        source: input.source
      },
      select
    });
    return toView(record);
  }

  async findById(id: string): Promise<CorporateActionView | null> {
    const record = await this.prisma.corporateAction.findUnique({ where: { id }, select });
    return record ? toView(record) : null;
  }

  async delete(id: string): Promise<boolean> {
    try {
      await this.prisma.corporateAction.delete({ where: { id } });
      return true;
    } catch {
      return false;
    }
  }

  async list(filter: CorporateActionListFilter): Promise<CorporateActionPage> {
    const records = await this.prisma.corporateAction.findMany({
      where: {
        ...(filter.assetId ? { assetId: filter.assetId } : {}),
        ...(filter.type ? { type: filter.type } : {}),
        ...(filter.from || filter.through
          ? {
              exDate: {
                ...(filter.from ? { gte: toDate(filter.from) } : {}),
                ...(filter.through ? { lte: toDate(filter.through) } : {})
              }
            }
          : {})
      },
      orderBy: [{ exDate: "desc" }, { id: "desc" }],
      take: filter.limit ?? 100,
      select
    });
    return { items: records.map(toView) };
  }

  async listForAssets(
    assetIds: readonly string[],
    options: { from?: string; through?: string; types?: readonly string[] }
  ): Promise<readonly CorporateActionView[]> {
    const uniqueIds = [...new Set(assetIds)];
    if (uniqueIds.length === 0) {
      return [];
    }
    const records = await this.prisma.corporateAction.findMany({
      where: {
        assetId: { in: uniqueIds },
        ...(options.types && options.types.length > 0 ? { type: { in: [...options.types] as never } } : {}),
        ...(options.from || options.through
          ? {
              exDate: {
                ...(options.from ? { gte: toDate(options.from) } : {}),
                ...(options.through ? { lte: toDate(options.through) } : {})
              }
            }
          : {})
      },
      orderBy: [{ exDate: "asc" }, { id: "asc" }],
      select
    });
    return records.map(toView);
  }
}
