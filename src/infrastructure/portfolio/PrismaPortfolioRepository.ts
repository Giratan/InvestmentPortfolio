import { Prisma, PrismaClient } from "@prisma/client";
import {
  PortfolioNotFoundError,
  PortfolioReferenceNotFoundError
} from "../../application/portfolio/PortfolioErrors.js";
import type {
  CreatePortfolioInput,
  PortfolioView,
  PortfolioWriteInput
} from "../../application/portfolio/PortfolioTypes.js";
import type { PortfolioRepository } from "../../application/ports/PortfolioRepository.js";

const portfolioSelection = {
  id: true,
  name: true,
  investedAmount: true,
  createdAt: true,
  updatedAt: true,
  baseCurrency: { select: { id: true, code: true, name: true } },
  positions: {
    orderBy: [{ asset: { ticker: "asc" } }, { id: "asc" }],
    select: {
      id: true,
      quantity: true,
      weight: true,
      purchasePrice: true,
      acquiredAt: true,
      asset: {
        select: {
          id: true,
          ticker: true,
          name: true,
          isActive: true,
          currency: { select: { code: true } }
        }
      }
    }
  }
} satisfies Prisma.PortfolioSelect;

type PortfolioRecord = Prisma.PortfolioGetPayload<{ select: typeof portfolioSelection }>;

function toPortfolioView(record: PortfolioRecord): PortfolioView {
  return {
    id: record.id,
    name: record.name,
    baseCurrency: record.baseCurrency,
    investedAmount: record.investedAmount.toString(),
    positions: record.positions.map((position) => ({
      id: position.id,
      asset: position.asset,
      quantity: position.quantity.toString(),
      weight: position.weight.toString(),
      purchasePrice: position.purchasePrice.toString(),
      acquiredAt: position.acquiredAt?.toISOString() ?? null
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString()
  };
}

function toCreatePosition(position: PortfolioWriteInput["positions"][number]) {
  return {
    assetId: position.assetId,
    quantity: new Prisma.Decimal(position.quantity),
    weight: new Prisma.Decimal(position.weight),
    purchasePrice: new Prisma.Decimal(position.purchasePrice),
    acquiredAt: position.acquiredAt ?? null
  };
}

export class PrismaPortfolioRepository implements PortfolioRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreatePortfolioInput): Promise<PortfolioView> {
    const record = await this.prisma.$transaction(async (transaction) => {
      await this.assertReferences(transaction, input);
      return transaction.portfolio.create({
        data: {
          userId: input.userId,
          name: input.name,
          baseCurrencyId: input.baseCurrencyId,
          positions: { create: input.positions.map(toCreatePosition) }
        },
        select: portfolioSelection
      });
    });
    return toPortfolioView(record);
  }

  async findOwnedBy(userId: string, portfolioId: string): Promise<PortfolioView | null> {
    const record = await this.prisma.portfolio.findFirst({
      where: { id: portfolioId, userId, deletedAt: null },
      select: portfolioSelection
    });
    return record ? toPortfolioView(record) : null;
  }

  async listOwnedBy(userId: string): Promise<readonly PortfolioView[]> {
    const records = await this.prisma.portfolio.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: portfolioSelection
    });
    return records.map(toPortfolioView);
  }

  async updateOwnedBy(
    userId: string,
    portfolioId: string,
    input: PortfolioWriteInput
  ): Promise<PortfolioView> {
    const record = await this.prisma.$transaction(async (transaction) => {
      const ownedPortfolio = await transaction.portfolio.updateMany({
        where: { id: portfolioId, userId, deletedAt: null },
        data: { name: input.name }
      });
      if (ownedPortfolio.count === 0) {
        throw new PortfolioNotFoundError();
      }

      await this.assertReferences(transaction, input);
      await transaction.portfolioAsset.deleteMany({ where: { portfolioId } });
      await transaction.portfolioAsset.createMany({
        data: input.positions.map((position) => ({
          portfolioId,
          ...toCreatePosition(position)
        }))
      });
      return transaction.portfolio.update({
        where: { id: portfolioId },
        data: { baseCurrencyId: input.baseCurrencyId },
        select: portfolioSelection
      });
    });
    return toPortfolioView(record);
  }

  async softDeleteOwnedBy(userId: string, portfolioId: string): Promise<boolean> {
    const result = await this.prisma.portfolio.updateMany({
      where: { id: portfolioId, userId, deletedAt: null },
      data: { deletedAt: new Date() }
    });
    return result.count > 0;
  }

  private async assertReferences(
    transaction: Prisma.TransactionClient,
    input: PortfolioWriteInput
  ): Promise<void> {
    const [currency, assets] = await Promise.all([
      transaction.currency.findUnique({
        where: { id: input.baseCurrencyId },
        select: { id: true }
      }),
      transaction.asset.findMany({
        where: {
          id: { in: input.positions.map(({ assetId }) => assetId) },
          isActive: true
        },
        select: { id: true }
      })
    ]);

    if (!currency || assets.length !== input.positions.length) {
      throw new PortfolioReferenceNotFoundError();
    }
  }
}
