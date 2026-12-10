import { Prisma, PrismaClient } from "@prisma/client";
import type { BenchmarkRateRepository } from "../../application/ports/BenchmarkRateRepository.js";
import type {
  BenchmarkRateObservation,
  BenchmarkRateObservationInput,
  BenchmarkRateRange
} from "../../application/benchmarkRates/BenchmarkRateTypes.js";

const batchSize = 100;

function toDatabaseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseCurrencyCode(value: string): "RUB" | "USD" | "EUR" {
  if (value === "RUB" || value === "USD" || value === "EUR") {
    return value;
  }
  throw new Error("Stored benchmark-rate currency code is invalid.");
}

export class PrismaBenchmarkRateRepository implements BenchmarkRateRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertObservations(
    observations: readonly BenchmarkRateObservationInput[],
    fetchedAt: Date
  ): Promise<void> {
    for (let offset = 0; offset < observations.length; offset += batchSize) {
      const batch = observations.slice(offset, offset + batchSize);
      await this.prisma.$transaction(batch.map((observation) =>
        this.prisma.benchmarkRateObservation.upsert({
          where: {
            sourceCode_effectiveDate: {
              sourceCode: observation.sourceCode,
              effectiveDate: toDatabaseDate(observation.effectiveDate)
            }
          },
          create: {
            currency: { connect: { code: observation.currencyCode } },
            sourceCode: observation.sourceCode,
            effectiveDate: toDatabaseDate(observation.effectiveDate),
            annualRatePercent: new Prisma.Decimal(observation.annualRatePercent),
            sourceUrl: observation.sourceUrl,
            fetchedAt
          },
          update: {
            currency: { connect: { code: observation.currencyCode } },
            annualRatePercent: new Prisma.Decimal(observation.annualRatePercent),
            sourceUrl: observation.sourceUrl,
            fetchedAt
          }
        })
      ));
    }
  }

  async listObservations(
    currencyCode: string,
    range: BenchmarkRateRange
  ): Promise<readonly BenchmarkRateObservation[]> {
    const records = await this.prisma.benchmarkRateObservation.findMany({
      where: {
        currency: { code: currencyCode },
        effectiveDate: {
          gte: toDatabaseDate(range.from),
          lte: toDatabaseDate(range.through)
        }
      },
      orderBy: [{ effectiveDate: "asc" }, { sourceCode: "asc" }],
      select: {
        id: true,
        currency: { select: { code: true } },
        sourceCode: true,
        effectiveDate: true,
        annualRatePercent: true,
        sourceUrl: true,
        fetchedAt: true
      }
    });

    return records.map((record): BenchmarkRateObservation => ({
      id: record.id,
      currencyCode: parseCurrencyCode(record.currency.code),
      sourceCode: record.sourceCode,
      effectiveDate: dateToString(record.effectiveDate),
      annualRatePercent: record.annualRatePercent.toString(),
      sourceUrl: record.sourceUrl,
      fetchedAt: record.fetchedAt.toISOString()
    }));
  }
}
