import { AnalysisStatus, Prisma, PrismaClient } from "@prisma/client";
import { PortfolioAnalysisCursorNotFoundError } from "../../application/portfolio/PortfolioAnalysisErrors.js";
import type { PortfolioAnalysisRepository } from "../../application/ports/PortfolioAnalysisRepository.js";
import type {
  BenchmarkRateAssumption,
  PortfolioAnalysisPage,
  PortfolioAnalysisInterpretation,
  PortfolioAnalysisResult,
  SavedPortfolioAnalysis
} from "../../application/portfolio/PortfolioAnalysisTypes.js";

const analysisSelection = {
  id: true,
  createdAt: true,
  resultSnapshot: true,
  interpretations: {
    where: { locale: "ru" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 1,
    select: {
      locale: true,
      source: true,
      summary: true,
      risks: true,
      recommendations: true
    }
  }
} satisfies Prisma.AnalysisSelect;

type AnalysisRecord = Prisma.AnalysisGetPayload<{ select: typeof analysisSelection }>;

function isStringArray(value: Prisma.JsonValue): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function toInterpretation(
  record: AnalysisRecord["interpretations"][number] | undefined,
  analysisId: string
): PortfolioAnalysisInterpretation | null {
  if (!record) {
    return null;
  }
  if (
    !isStringArray(record.risks) ||
    !isStringArray(record.recommendations) ||
    record.source !== "deterministic" &&
    record.source !== "external"
  ) {
    throw new Error(`Analysis ${analysisId} has an invalid interpretation.`);
  }
  return {
    locale: "ru",
    source: record.source,
    summary: record.summary,
    risks: record.risks,
    recommendations: record.recommendations
  };
}

interface AnalysisSnapshot extends Prisma.JsonObject {
  portfolioId: string;
  methodology: "fixed_weight_rebalanced_scenario";
  positionWeights: { assetId: string; ticker: string; weight: string }[];
  quoteSources: { code: string; name: string }[];
  from: string;
  through: string;
  riskFreeRateMode?: "manual" | "benchmark";
  annualRiskFreeRate: string | null;
  benchmarkRate?: Prisma.JsonValue;
  commonQuoteDateCount: number;
  dailyReturnObservationCount: number;
  periodReturn: number;
  annualizedReturn: number;
  annualizedVolatility: number;
  sharpeRatio: number | null;
  valueAtRisk95: number;
  concentrationIndex: number;
  diversificationIndex: number;
}

function isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isQuoteSource(
  value: Prisma.JsonValue
): value is Prisma.JsonObject & { code: string; name: string } {
  return isJsonObject(value) &&
    typeof value.code === "string" &&
    typeof value.name === "string";
}

function isPositionWeight(
  value: Prisma.JsonValue
): value is Prisma.JsonObject & {
  assetId: string;
  ticker: string;
  weight: string;
} {
  return isJsonObject(value) &&
    typeof value.assetId === "string" &&
    typeof value.ticker === "string" &&
    typeof value.weight === "string";
}

function isBenchmarkRateAssumption(
  value: Prisma.JsonValue
): value is Prisma.JsonObject & BenchmarkRateAssumption {
  if (
    !isJsonObject(value) ||
    (value.currencyCode !== "RUB" && value.currencyCode !== "USD" && value.currencyCode !== "EUR") ||
    (value.sourceCode !== "RUONIA" && value.sourceCode !== "SOFR" && value.sourceCode !== "ESTR") ||
    !Array.isArray(value.fixings)
  ) {
    return false;
  }
  const expected = {
    RUB: { source: "RUONIA", basis: "ACT/ACT (365/366)", legacyBasis: 365 },
    USD: { source: "SOFR", basis: "ACT/360", legacyBasis: 360 },
    EUR: { source: "ESTR", basis: "ACT/360", legacyBasis: 360 }
  }[value.currencyCode];
  return value.sourceCode === expected.source &&
    (value.dayCountBasis === expected.basis ||
      value.dayCountBasis === expected.legacyBasis) &&
    value.fixings.every((fixing) =>
      isJsonObject(fixing) &&
      typeof fixing.effectiveDate === "string" &&
      typeof fixing.annualRatePercent === "string" &&
      typeof fixing.sourceUrl === "string" &&
      fixing.sourceUrl.startsWith("https://") &&
      typeof fixing.fetchedAt === "string" &&
      Number.isFinite(Date.parse(fixing.fetchedAt))
    );
}

function isAnalysisSnapshot(value: Prisma.JsonValue): value is AnalysisSnapshot {
  if (!isJsonObject(value)) {
    return false;
  }
  const riskFreeRateMode = value.riskFreeRateMode === undefined
    ? "manual"
    : value.riskFreeRateMode;
  const annualRiskFreeRate = value.annualRiskFreeRate;
  const benchmarkRate = value.benchmarkRate;
  const validRiskFreeRate = riskFreeRateMode === "manual"
    ? typeof annualRiskFreeRate === "string" && benchmarkRate == null
    : riskFreeRateMode === "benchmark" &&
      annualRiskFreeRate === null &&
      benchmarkRate !== null &&
      benchmarkRate !== undefined &&
      isBenchmarkRateAssumption(benchmarkRate);
  return typeof value.portfolioId === "string" &&
    value.methodology === "fixed_weight_rebalanced_scenario" &&
    Array.isArray(value.positionWeights) &&
    value.positionWeights.every(isPositionWeight) &&
    Array.isArray(value.quoteSources) &&
    value.quoteSources.every(isQuoteSource) &&
    typeof value.from === "string" &&
    typeof value.through === "string" &&
    validRiskFreeRate &&
    typeof value.commonQuoteDateCount === "number" &&
    typeof value.dailyReturnObservationCount === "number" &&
    Number.isFinite(value.commonQuoteDateCount) &&
    typeof value.periodReturn === "number" &&
    Number.isFinite(value.periodReturn) &&
    typeof value.annualizedReturn === "number" &&
    Number.isFinite(value.annualizedReturn) &&
    typeof value.annualizedVolatility === "number" &&
    Number.isFinite(value.annualizedVolatility) &&
    (value.sharpeRatio === null ||
      typeof value.sharpeRatio === "number" && Number.isFinite(value.sharpeRatio)) &&
    typeof value.valueAtRisk95 === "number" &&
    Number.isFinite(value.valueAtRisk95) &&
    typeof value.concentrationIndex === "number" &&
    Number.isFinite(value.concentrationIndex) &&
    typeof value.diversificationIndex === "number" &&
    Number.isFinite(value.diversificationIndex);
}

function toSavedAnalysis(record: AnalysisRecord): SavedPortfolioAnalysis {
  if (!record.resultSnapshot || !isAnalysisSnapshot(record.resultSnapshot)) {
    throw new Error(`Analysis ${record.id} has an invalid result snapshot.`);
  }
  const benchmarkRate = record.resultSnapshot.benchmarkRate;
  if (
    benchmarkRate !== null &&
    benchmarkRate !== undefined &&
    !isBenchmarkRateAssumption(benchmarkRate)
  ) {
    throw new Error(`Analysis ${record.id} has an invalid benchmark-rate snapshot.`);
  }

  const result: PortfolioAnalysisResult = {
    portfolioId: record.resultSnapshot.portfolioId,
    methodology: "fixed_weight_rebalanced_scenario",
    positionWeights: record.resultSnapshot.positionWeights.map((position) => ({
      assetId: position.assetId,
      ticker: position.ticker,
      weight: position.weight
    })),
    quoteSources: record.resultSnapshot.quoteSources.map((source) => ({
      code: source.code,
      name: source.name
    })),
    from: record.resultSnapshot.from,
    through: record.resultSnapshot.through,
    riskFreeRateMode: record.resultSnapshot.riskFreeRateMode ?? "manual",
    annualRiskFreeRate: record.resultSnapshot.annualRiskFreeRate,
    benchmarkRate: benchmarkRate == null
      ? null
      : {
          currencyCode: benchmarkRate.currencyCode,
          sourceCode: benchmarkRate.sourceCode,
          dayCountBasis: benchmarkRate.dayCountBasis,
          fixings: benchmarkRate.fixings.map((fixing) => ({
            effectiveDate: fixing.effectiveDate,
            annualRatePercent: fixing.annualRatePercent,
            sourceUrl: fixing.sourceUrl,
            fetchedAt: fixing.fetchedAt
          }))
        },
    commonQuoteDateCount: record.resultSnapshot.commonQuoteDateCount,
    dailyReturnObservationCount: record.resultSnapshot.dailyReturnObservationCount,
    periodReturn: record.resultSnapshot.periodReturn,
    annualizedReturn: record.resultSnapshot.annualizedReturn,
    annualizedVolatility: record.resultSnapshot.annualizedVolatility,
    sharpeRatio: record.resultSnapshot.sharpeRatio,
    valueAtRisk95: record.resultSnapshot.valueAtRisk95,
    concentrationIndex: record.resultSnapshot.concentrationIndex,
    diversificationIndex: record.resultSnapshot.diversificationIndex
  };
  return {
    ...result,
    analysisId: record.id,
    createdAt: record.createdAt.toISOString(),
    interpretation: toInterpretation(record.interpretations[0], record.id)
  };
}

function toDatabaseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export class PrismaPortfolioAnalysisRepository implements PortfolioAnalysisRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async saveCompleted(
    result: PortfolioAnalysisResult,
    interpretation: PortfolioAnalysisInterpretation
  ): Promise<SavedPortfolioAnalysis> {
    const completedAt = new Date();
    const record = await this.prisma.analysis.create({
      data: {
        portfolioId: result.portfolioId,
        status: AnalysisStatus.COMPLETED,
        periodStart: toDatabaseDate(result.from),
        periodEnd: toDatabaseDate(result.through),
        riskFreeRate: result.annualRiskFreeRate === null
          ? null
          : new Prisma.Decimal(result.annualRiskFreeRate),
        confidenceLevel: new Prisma.Decimal("0.95"),
        portfolioReturn: new Prisma.Decimal(result.periodReturn),
        volatility: new Prisma.Decimal(result.annualizedVolatility),
        sharpeRatio: result.sharpeRatio === null
          ? null
          : new Prisma.Decimal(result.sharpeRatio),
        valueAtRisk: new Prisma.Decimal(result.valueAtRisk95),
        diversification: new Prisma.Decimal(result.diversificationIndex),
        concentration: new Prisma.Decimal(result.concentrationIndex),
        resultSnapshot: {
          ...result,
          benchmarkRate: result.benchmarkRate
            ? {
                currencyCode: result.benchmarkRate.currencyCode,
                sourceCode: result.benchmarkRate.sourceCode,
                dayCountBasis: result.benchmarkRate.dayCountBasis,
                fixings: result.benchmarkRate.fixings.map((fixing) => ({
                  effectiveDate: fixing.effectiveDate,
                  annualRatePercent: fixing.annualRatePercent,
                  sourceUrl: fixing.sourceUrl,
                  fetchedAt: fixing.fetchedAt
                }))
              }
            : null,
          quoteSources: result.quoteSources.map((source) => ({
            code: source.code,
            name: source.name
          }))
        },
        interpretations: {
          create: {
            locale: interpretation.locale,
            source: interpretation.source,
            summary: interpretation.summary,
            risks: [...interpretation.risks],
            recommendations: [...interpretation.recommendations]
          }
        },
        completedAt
      },
      select: analysisSelection
    });
    return toSavedAnalysis(record);
  }

  async listCompletedForPortfolio(
    portfolioId: string,
    limit: number,
    cursor?: string
  ): Promise<PortfolioAnalysisPage> {
    if (cursor) {
      const cursorExists = await this.prisma.analysis.findFirst({
        where: {
          id: cursor,
          portfolioId,
          status: AnalysisStatus.COMPLETED
        },
        select: { id: true }
      });
      if (!cursorExists) {
        throw new PortfolioAnalysisCursorNotFoundError();
      }
    }

    const records = await this.prisma.analysis.findMany({
      where: { portfolioId, status: AnalysisStatus.COMPLETED },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: analysisSelection
    });
    const hasMore = records.length > limit;
    const pageRecords = hasMore ? records.slice(0, limit) : records;
    return {
      items: pageRecords.map(toSavedAnalysis),
      nextCursor: hasMore ? pageRecords[pageRecords.length - 1]?.id ?? null : null
    };
  }

  async countCompletedForPortfolio(portfolioId: string): Promise<number> {
    return this.prisma.analysis.count({
      where: { portfolioId, status: AnalysisStatus.COMPLETED }
    });
  }

  async findCompletedByIdForPortfolio(
    portfolioId: string,
    analysisId: string
  ): Promise<SavedPortfolioAnalysis | null> {
    const record = await this.prisma.analysis.findFirst({
      where: {
        id: analysisId,
        portfolioId,
        status: AnalysisStatus.COMPLETED
      },
      select: analysisSelection
    });
    return record ? toSavedAnalysis(record) : null;
  }
}
