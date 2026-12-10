import { Prisma, PrismaClient } from "@prisma/client";
import type { CurrencyRateRepository } from "../../application/ports/CurrencyRateRepository.js";
import type {
  CurrencyRateListFilter,
  CurrencyRatePage,
  CurrencyRateRecord,
  CurrencyRateUpsertInput
} from "../../application/currencyRates/CurrencyRateTypes.js";

function toDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function toRecord(record: {
  id: string;
  rate: Prisma.Decimal;
  rateDate: Date;
  source: string;
  createdAt: Date;
  baseCurrency: { code: string };
  quoteCurrency: { code: string };
}): CurrencyRateRecord {
  return {
    id: record.id,
    baseCurrencyCode: record.baseCurrency.code,
    quoteCurrencyCode: record.quoteCurrency.code,
    rate: record.rate.toString(),
    rateDate: dateToString(record.rateDate),
    source: record.source,
    createdAt: record.createdAt.toISOString()
  };
}

const select = {
  id: true,
  rate: true,
  rateDate: true,
  source: true,
  createdAt: true,
  baseCurrency: { select: { code: true } },
  quoteCurrency: { select: { code: true } }
} satisfies Prisma.CurrencyRateSelect;

export class PrismaCurrencyRateRepository implements CurrencyRateRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async knownCurrencyCodes(): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.currency.findMany({ select: { code: true } });
    return new Set(rows.map((row) => row.code));
  }

  async upsertRate(input: CurrencyRateUpsertInput): Promise<CurrencyRateRecord> {
    const [base, quote] = await Promise.all([
      this.prisma.currency.findUnique({ where: { code: input.baseCurrencyCode }, select: { id: true } }),
      this.prisma.currency.findUnique({ where: { code: input.quoteCurrencyCode }, select: { id: true } })
    ]);
    if (!base || !quote) {
      throw new Error("Unknown currency code for exchange rate.");
    }
    const record = await this.prisma.currencyRate.upsert({
      where: {
        baseCurrencyId_quoteCurrencyId_rateDate_source: {
          baseCurrencyId: base.id,
          quoteCurrencyId: quote.id,
          rateDate: toDate(input.rateDate),
          source: input.source
        }
      },
      create: {
        baseCurrency: { connect: { code: input.baseCurrencyCode } },
        quoteCurrency: { connect: { code: input.quoteCurrencyCode } },
        rate: new Prisma.Decimal(input.rate),
        rateDate: toDate(input.rateDate),
        source: input.source
      },
      update: {
        rate: new Prisma.Decimal(input.rate)
      },
      select
    });
    return toRecord(record);
  }

  async getLatestRate(
    baseCurrencyCode: string,
    quoteCurrencyCode: string,
    onOrBefore: string
  ): Promise<CurrencyRateRecord | null> {
    const record = await this.prisma.currencyRate.findFirst({
      where: {
        baseCurrency: { code: baseCurrencyCode },
        quoteCurrency: { code: quoteCurrencyCode },
        rateDate: { lte: toDate(onOrBefore) }
      },
      orderBy: { rateDate: "desc" },
      select
    });
    return record ? toRecord(record) : null;
  }

  async listRates(filter: CurrencyRateListFilter): Promise<CurrencyRatePage> {
    const records = await this.prisma.currencyRate.findMany({
      where: {
        ...(filter.baseCurrencyCode ? { baseCurrency: { code: filter.baseCurrencyCode } } : {}),
        ...(filter.quoteCurrencyCode ? { quoteCurrency: { code: filter.quoteCurrencyCode } } : {}),
        ...(filter.from || filter.through
          ? {
              rateDate: {
                ...(filter.from ? { gte: toDate(filter.from) } : {}),
                ...(filter.through ? { lte: toDate(filter.through) } : {})
              }
            }
          : {})
      },
      orderBy: [{ rateDate: "desc" }, { baseCurrencyId: "asc" }],
      take: filter.limit ?? 100,
      select
    });
    return { items: records.map(toRecord) };
  }
}
