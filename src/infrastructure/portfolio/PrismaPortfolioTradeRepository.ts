import { Prisma, PrismaClient } from "@prisma/client";
import type {
  ExecuteTradeInput,
  PortfolioTradeRepository
} from "../../application/ports/PortfolioTradeRepository.js";
import type {
  PortfolioTradeView,
  TradePage
} from "../../application/portfolio/PortfolioTradeTypes.js";
import {
  InsufficientInvestedAmountError,
  InsufficientPositionQuantityError,
  InvalidTradeRequestError
} from "../../application/portfolio/PortfolioTradeErrors.js";

const tradeSelect = {
  id: true,
  portfolioId: true,
  side: true,
  quantity: true,
  price: true,
  fee: true,
  settledAmount: true,
  realizedProfitLoss: true,
  fxRate: true,
  fxRateDate: true,
  fxSource: true,
  fxDirection: true,
  executedAt: true,
  createdAt: true,
  assetId: true,
  asset: { select: { id: true, ticker: true, name: true } },
  currency: { select: { code: true } }
} satisfies Prisma.PortfolioTradeSelect;

type TradeRecord = Prisma.PortfolioTradeGetPayload<{ select: typeof tradeSelect }>;

function toTradeView(record: TradeRecord, portfolioCurrencyCode: string): PortfolioTradeView {
  return {
    id: record.id,
    portfolioId: record.portfolioId,
    assetId: record.assetId,
    asset: record.asset,
    side: record.side,
    quantity: record.quantity.toString(),
    price: record.price.toString(),
    fee: record.fee.toString(),
    currencyCode: record.currency.code,
    settledAmount: record.settledAmount.toString(),
    realizedProfitLoss: record.realizedProfitLoss?.toString(),
    portfolioCurrencyCode,
    fxRate: record.fxRate?.toString(),
    fxRateDate: record.fxRateDate?.toISOString().slice(0, 10),
    fxSource: record.fxSource ?? undefined,
    fxDirection: record.fxDirection === "INVERSE" ? "INVERSE" : record.fxDirection === "DIRECT" ? "DIRECT" : undefined,
    executedAt: record.executedAt.toISOString(),
    createdAt: record.createdAt.toISOString()
  };
}

function decodeCursor(cursor: string): { executedAt: Date; id: string } {
  const separator = cursor.lastIndexOf("|");
  const executedAtRaw = separator > 0 ? cursor.slice(0, separator) : "";
  const id = separator > 0 ? cursor.slice(separator + 1) : "";
  const executedAt = new Date(executedAtRaw);
  if (!id || !Number.isFinite(executedAt.getTime())) {
    throw new InvalidTradeRequestError("Invalid trade cursor.");
  }
  return { executedAt, id };
}

function encodeCursor(executedAt: Date, id: string): string {
  return `${executedAt.toISOString()}|${id}`;
}

export class PrismaPortfolioTradeRepository implements PortfolioTradeRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async executeTrade(input: ExecuteTradeInput): Promise<PortfolioTradeView> {
    const quantity = new Prisma.Decimal(input.quantity);
    const price = new Prisma.Decimal(input.price);
    const fee = new Prisma.Decimal(input.fee);
    const settledAmount = new Prisma.Decimal(input.settledAmount);

    return this.prisma.$transaction(async (tx) => {
      const portfolio = await tx.portfolio.findUniqueOrThrow({
        where: { id: input.portfolioId },
        select: {
          id: true,
          investedAmount: true,
          baseCurrency: { select: { code: true, id: true } }
        }
      });

      if (input.side === "BUY") {
        const debited = await tx.portfolio.updateMany({
          where: { id: portfolio.id, investedAmount: { gte: settledAmount } },
          data: { investedAmount: { decrement: settledAmount } }
        });
        if (debited.count === 0) {
          throw new InsufficientInvestedAmountError();
        }
      } else {
        const sold = await tx.portfolioAsset.updateMany({
          where: { id: input.positionId, quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity } }
        });
        if (sold.count === 0) {
          throw new InsufficientPositionQuantityError();
        }
        await tx.portfolio.update({
          where: { id: portfolio.id },
          data: { investedAmount: { increment: settledAmount } }
        });
      }

      if (input.side === "BUY") {
        const position = await tx.portfolioAsset.findUniqueOrThrow({
          where: { id: input.positionId },
          select: { quantity: true, purchasePrice: true }
        });
        const newQuantity = position.quantity.add(quantity);
        const costBasis = position.quantity.mul(position.purchasePrice)
          .add(quantity.mul(price));
        const averagePrice = costBasis.div(newQuantity);
        await tx.portfolioAsset.update({
          where: { id: input.positionId },
          data: { quantity: newQuantity, purchasePrice: averagePrice }
        });
      }

      const assetCurrency = await tx.currency.findUniqueOrThrow({
        where: { code: input.assetCurrencyCode },
        select: { id: true }
      });

      const trade = await tx.portfolioTrade.create({
        data: {
          portfolio: { connect: { id: portfolio.id } },
          asset: { connect: { id: input.assetId } },
          side: input.side,
          quantity,
          price,
          fee,
          currency: { connect: { id: assetCurrency.id } },
          settledAmount,
          realizedProfitLoss: input.realizedProfitLoss === undefined
            ? null
            : new Prisma.Decimal(input.realizedProfitLoss),
          fxRate: input.fx ? new Prisma.Decimal(input.fx.rate) : null,
          fxRateDate: input.fx ? new Date(`${input.fx.rateDate}T00:00:00.000Z`) : null,
          fxSource: input.fx?.source ?? null,
          fxDirection: input.fx?.direction ?? null,
          executedAt: input.executedAt
        },
        select: tradeSelect
      });

      return toTradeView(trade, portfolio.baseCurrency.code);
    });
  }

  async listTrades(
    portfolioId: string,
    options: { limit: number; cursor?: string }
  ): Promise<TradePage> {
    const cursor = options.cursor ? decodeCursor(options.cursor) : undefined;
    const records = await this.prisma.portfolioTrade.findMany({
      where: {
        portfolioId,
        ...(cursor
          ? {
              OR: [
                { executedAt: { lt: cursor.executedAt } },
                { executedAt: cursor.executedAt, id: { lt: cursor.id } }
              ]
            }
          : {})
      },
      orderBy: [{ executedAt: "desc" }, { id: "desc" }],
      take: options.limit + 1,
      select: tradeSelect
    });
    const hasMore = records.length > options.limit;
    const items = records.slice(0, options.limit);
    const portfolio = await this.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolioId },
      select: { baseCurrency: { select: { code: true } } }
    });
    const last = items[items.length - 1];
    return {
      items: items.map((record) => toTradeView(record, portfolio.baseCurrency.code)),
      nextCursor: hasMore && last ? encodeCursor(last.executedAt, last.id) : undefined
    };
  }

  async listTradesForPeriod(
    portfolioId: string,
    options: { from?: string; through?: string; limit: number }
  ): Promise<readonly PortfolioTradeView[]> {
    const from = options.from ? new Date(`${options.from}T00:00:00.000Z`) : undefined;
    const through = options.through ? new Date(`${options.through}T23:59:59.999Z`) : undefined;
    const records = await this.prisma.portfolioTrade.findMany({
      where: {
        portfolioId,
        ...(from || through
          ? {
              executedAt: {
                ...(from ? { gte: from } : {}),
                ...(through ? { lte: through } : {})
              }
            }
          : {})
      },
      orderBy: [{ executedAt: "asc" }, { id: "asc" }],
      take: options.limit,
      select: tradeSelect
    });
    const portfolio = await this.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolioId },
      select: { baseCurrency: { select: { code: true } } }
    });
    return records.map((record) => toTradeView(record, portfolio.baseCurrency.code));
  }
}
