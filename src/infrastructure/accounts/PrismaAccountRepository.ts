import { Prisma, PrismaClient } from "@prisma/client";
import type {
  AccountRecord,
  AccountRepository,
  ApplyAccountOperationInput,
  PaymentCardRecord
} from "../../application/ports/AccountRepository.js";
import type {
  AccountTransactionView,
  LedgerEntryView,
  PaymentCardStatus,
  TransactionPage
} from "../../application/accounts/AccountTypes.js";
import {
  AccountNotFoundError,
  InsufficientAccountFundsError,
  InsufficientInvestedFundsError,
  InvalidAccountRequestError
} from "../../application/accounts/AccountErrors.js";

function toDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function toAccountView(record: {
  id: string;
  userId: string;
  cashBalance: Prisma.Decimal;
  currency: { code: string };
  createdAt: Date;
  updatedAt: Date;
}): AccountRecord {
  return {
    id: record.id,
    userId: record.userId,
    currencyCode: record.currency.code,
    cashBalance: record.cashBalance.toString(),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString()
  };
}

function toCardRecord(record: {
  id: string;
  userId: string;
  brand: string;
  last4: string;
  maskedPan: string;
  panHash: string;
  isTest: boolean;
  testBalance: Prisma.Decimal | null;
  status: PaymentCardStatus;
  createdAt: Date;
}): PaymentCardRecord {
  return {
    id: record.id,
    userId: record.userId,
    brand: record.brand,
    last4: record.last4,
    maskedPan: record.maskedPan,
    panHash: record.panHash,
    isTest: record.isTest,
    testBalance: record.testBalance === null ? null : record.testBalance.toString(),
    status: record.status,
    createdAt: record.createdAt.toISOString()
  };
}

function toTransactionView(record: {
  id: string;
  type: AccountTransactionView["type"];
  status: AccountTransactionView["status"];
  amount: Prisma.Decimal;
  currency: { code: string };
  portfolioId: string | null;
  paymentCardId: string | null;
  fxAmount: Prisma.Decimal | null;
  fxCurrency: { code: string } | null;
  fxRate: Prisma.Decimal | null;
  fxRateDate: Date | null;
  fxSource: string | null;
  fxDirection: string | null;
  description: string | null;
  createdAt: Date;
  completedAt: Date | null;
}): AccountTransactionView {
  return {
    id: record.id,
    type: record.type,
    status: record.status,
    amount: record.amount.toString(),
    currencyCode: record.currency.code,
    portfolioId: record.portfolioId ?? undefined,
    paymentCardId: record.paymentCardId ?? undefined,
    fx: record.fxAmount !== null && record.fxCurrency !== null && record.fxRate !== null &&
        record.fxRateDate !== null && record.fxSource !== null && record.fxDirection !== null
      ? {
          amount: record.fxAmount.toString(),
          currencyCode: record.fxCurrency.code,
          rate: record.fxRate.toString(),
          rateDate: dateToString(record.fxRateDate),
          source: record.fxSource,
          direction: record.fxDirection === "INVERSE" ? "INVERSE" : "DIRECT"
        }
      : undefined,
    description: record.description ?? undefined,
    createdAt: record.createdAt.toISOString(),
    completedAt: record.completedAt?.toISOString()
  };
}

const transactionSelect = {
  id: true,
  type: true,
  status: true,
  amount: true,
  currency: { select: { code: true } },
  portfolioId: true,
  paymentCardId: true,
  fxAmount: true,
  fxCurrency: { select: { code: true } },
  fxRate: true,
  fxRateDate: true,
  fxSource: true,
  fxDirection: true,
  description: true,
  createdAt: true,
  completedAt: true
} satisfies Prisma.AccountTransactionSelect;

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const separator = cursor.lastIndexOf("|");
  const createdAtRaw = separator > 0 ? cursor.slice(0, separator) : "";
  const id = separator > 0 ? cursor.slice(separator + 1) : "";
  const createdAt = new Date(createdAtRaw);
  if (!id || !Number.isFinite(createdAt.getTime())) {
    throw new InvalidAccountRequestError("Invalid transaction cursor.");
  }
  return { createdAt, id };
}

function encodeCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}|${id}`;
}

export class PrismaAccountRepository implements AccountRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByUserId(userId: string): Promise<AccountRecord | null> {
    const record = await this.prisma.account.findUnique({
      where: { userId },
      include: { currency: { select: { code: true } } }
    });
    return record ? toAccountView(record) : null;
  }

  async create(userId: string, currencyCode: string): Promise<AccountRecord> {
    const currency = await this.prisma.currency.findUnique({ where: { code: currencyCode } });
    if (!currency) {
      throw new InvalidAccountRequestError("Unknown currency code.");
    }
    const record = await this.prisma.account.create({
      data: {
        user: { connect: { id: userId } },
        currency: { connect: { id: currency.id } },
        cashBalance: new Prisma.Decimal(0)
      },
      include: { currency: { select: { code: true } } }
    });
    return toAccountView(record);
  }

  async listPaymentCards(userId: string): Promise<readonly PaymentCardRecord[]> {
    const records = await this.prisma.paymentCard.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" }
    });
    return records.map(toCardRecord);
  }

  async countPaymentCards(userId: string): Promise<number> {
    return this.prisma.paymentCard.count({ where: { userId } });
  }

  async findPaymentCard(cardId: string): Promise<PaymentCardRecord | null> {
    const record = await this.prisma.paymentCard.findUnique({ where: { id: cardId } });
    return record ? toCardRecord(record) : null;
  }

  async findActivePaymentCardByPanHash(
    userId: string,
    panHash: string
  ): Promise<PaymentCardRecord | null> {
    const record = await this.prisma.paymentCard.findFirst({
      where: { userId, panHash, status: "ACTIVE" }
    });
    return record ? toCardRecord(record) : null;
  }

  async createPaymentCard(input: {
    userId: string;
    brand: string;
    last4: string;
    maskedPan: string;
    panHash: string;
    isTest: boolean;
    testBalance?: string;
  }): Promise<PaymentCardRecord> {
    const record = await this.prisma.paymentCard.create({
      data: {
        user: { connect: { id: input.userId } },
        brand: input.brand,
        last4: input.last4,
        maskedPan: input.maskedPan,
        panHash: input.panHash,
        isTest: input.isTest,
        testBalance: input.testBalance === undefined ? null : new Prisma.Decimal(input.testBalance)
      }
    });
    return toCardRecord(record);
  }

  async setPaymentCardStatus(cardId: string, status: PaymentCardStatus): Promise<void> {
    await this.prisma.paymentCard.update({
      where: { id: cardId },
      data: { status }
    });
  }

  async applyOperation(input: ApplyAccountOperationInput): Promise<AccountTransactionView> {
    const amount = new Prisma.Decimal(input.amount);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      if (input.balanceDirection === "DEBIT") {
        const debited = await tx.account.updateMany({
          where: { id: input.accountId, cashBalance: { gte: amount } },
          data: { cashBalance: { decrement: amount } }
        });
        if (debited.count === 0) {
          const exists = await tx.account.findUnique({ where: { id: input.accountId }, select: { id: true } });
          if (!exists) {
            throw new AccountNotFoundError();
          }
          throw new InsufficientAccountFundsError();
        }
      } else {
        await tx.account.update({
          where: { id: input.accountId },
          data: { cashBalance: { increment: amount } }
        });
      }

      if (input.investedMovement) {
        const investedAmount = new Prisma.Decimal(input.investedMovement.amount);
        if (input.type === "PORTFOLIO_INVEST") {
          await tx.portfolio.update({
            where: { id: input.portfolioId! },
            data: { investedAmount: { increment: investedAmount } }
          });
        } else {
          const paid = await tx.portfolio.updateMany({
            where: { id: input.portfolioId!, investedAmount: { gte: investedAmount } },
            data: { investedAmount: { decrement: investedAmount } }
          });
          if (paid.count === 0) {
            throw new InsufficientInvestedFundsError();
          }
        }
      }

      if (input.cardTestDebit !== undefined && input.paymentCardId) {
        await tx.paymentCard.update({
          where: { id: input.paymentCardId },
          data: { testBalance: { decrement: new Prisma.Decimal(input.cardTestDebit) } }
        });
      }
      if (input.cardTestCredit !== undefined && input.paymentCardId) {
        await tx.paymentCard.update({
          where: { id: input.paymentCardId },
          data: { testBalance: { increment: new Prisma.Decimal(input.cardTestCredit) } }
        });
      }

      const transaction = await tx.accountTransaction.create({
        data: {
          account: { connect: { id: input.accountId } },
          type: input.type,
          status: "COMPLETED",
          amount,
          currency: { connect: { code: input.currencyCode } },
          portfolio: input.portfolioId ? { connect: { id: input.portfolioId } } : undefined,
          paymentCard: input.paymentCardId ? { connect: { id: input.paymentCardId } } : undefined,
          fxAmount: input.fx ? new Prisma.Decimal(input.fx.amount) : null,
          fxCurrency: input.fx ? { connect: { code: input.fx.currencyCode } } : undefined,
          fxRate: input.fx ? new Prisma.Decimal(input.fx.rate) : null,
          fxRateDate: input.fx ? toDate(input.fx.rateDate) : null,
          fxSource: input.fx?.source ?? null,
          fxDirection: input.fx?.direction ?? null,
          description: input.description ?? null,
          completedAt: now
        },
        select: transactionSelect
      });

      const cashDirection = input.balanceDirection === "CREDIT" ? "CREDIT" : "DEBIT";
      const accountCurrency = await tx.currency.findUnique({
        where: { code: input.currencyCode },
        select: { id: true }
      });
      if (!accountCurrency) {
        throw new InvalidAccountRequestError("Unknown transaction currency code.");
      }
      const entries: Prisma.LedgerEntryCreateManyInput[] = [{
        transactionId: transaction.id,
        accountId: input.accountId,
        direction: cashDirection,
        amount,
        currencyId: accountCurrency.id,
        memo: input.description ?? null
      }];

      if (input.investedMovement) {
        const investedCurrency = await tx.currency.findUnique({
          where: { code: input.investedMovement.currencyCode },
          select: { id: true }
        });
        if (!investedCurrency) {
          throw new InvalidAccountRequestError("Unknown invested currency code.");
        }
        entries.push({
          transactionId: transaction.id,
          accountId: input.accountId,
          direction: input.type === "PORTFOLIO_INVEST" ? "CREDIT" : "DEBIT",
          amount: new Prisma.Decimal(input.investedMovement.amount),
          currencyId: investedCurrency.id,
          memo: `PORTFOLIO:${input.portfolioId}`
        });
      }

      await tx.ledgerEntry.createMany({ data: entries });
      return toTransactionView(transaction);
    });
  }

  async listTransactions(accountId: string, options: {
    limit: number;
    cursor?: string;
  }): Promise<TransactionPage> {
    const cursor = options.cursor ? decodeCursor(options.cursor) : undefined;
    const records = await this.prisma.accountTransaction.findMany({
      where: {
        accountId,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } }
              ]
            }
          : {})
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: options.limit + 1,
      select: transactionSelect
    });
    const hasMore = records.length > options.limit;
    const items = records.slice(0, options.limit);
    const last = items[items.length - 1];
    return {
      items: items.map(toTransactionView),
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : undefined
    };
  }

  async listLedgerEntries(accountId: string, options: {
    limit: number;
    cursor?: string;
  }): Promise<readonly LedgerEntryView[]> {
    const cursor = options.cursor ? decodeCursor(options.cursor) : undefined;
    const records = await this.prisma.ledgerEntry.findMany({
      where: {
        accountId,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } }
              ]
            }
          : {})
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: options.limit,
      include: { currency: { select: { code: true } } }
    });
    return records.map((record): LedgerEntryView => ({
      id: record.id,
      transactionId: record.transactionId,
      direction: record.direction,
      amount: record.amount.toString(),
      currencyCode: record.currency.code,
      memo: record.memo ?? undefined,
      createdAt: record.createdAt.toISOString()
    }));
  }
}
