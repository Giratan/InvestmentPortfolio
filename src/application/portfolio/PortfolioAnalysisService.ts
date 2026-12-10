import type { AIProvider, AIProviderInput } from "../ports/AIProvider.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import type { BenchmarkRateRepository } from "../ports/BenchmarkRateRepository.js";
import type { PortfolioAnalysisRepository } from "../ports/PortfolioAnalysisRepository.js";
import type { PrivateHistoricalQuoteRepository } from "../ports/PrivateHistoricalQuoteRepository.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import { calculateBenchmarkAccrual, benchmarkRateQueryStart } from "./BenchmarkRateAccrual.js";
import {
  InsufficientPortfolioHistoryError,
  InvalidPortfolioAnalysisDataError,
  InvalidPortfolioAnalysisRequestError,
  MisalignedPortfolioQuoteHistoryError,
  UnsupportedBenchmarkRateCurrencyError,
  UnsupportedPortfolioCurrencyError
} from "./PortfolioAnalysisErrors.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";
import type {
  PortfolioAnalysisInput,
  PortfolioAnalysisInterpretation,
  PortfolioAnalysisPage,
  PortfolioAnalysisResult,
  SavedPortfolioAnalysis
} from "./PortfolioAnalysisTypes.js";
import type { PortfolioView } from "./PortfolioTypes.js";

const tradingDaysPerYear = 252;
const minimumReturnObservations = tradingDaysPerYear;
const maximumAnalysisPeriodDays = 1_830;
const annualRatePattern = /^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/;
const metricPrecision = 8;
const percentFormatter = new Intl.NumberFormat("ru-RU", {
  style: "percent",
  maximumFractionDigits: 2
});
const ratioFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2
});

function createInterpretation(
  result: PortfolioAnalysisResult
): PortfolioAnalysisInterpretation {
  const sharpeDescription = result.sharpeRatio === null
    ? "не рассчитан из-за нулевой волатильности"
    : ratioFormatter.format(result.sharpeRatio);
  return {
    locale: "ru",
    source: "deterministic",
    summary: [
      `За период ${result.from} — ${result.through} модельная доходность составила ${percentFormatter.format(result.periodReturn)}.`,
      `Геометрическая доходность в пересчёте на год — ${percentFormatter.format(result.annualizedReturn)}, годовая волатильность — ${percentFormatter.format(result.annualizedVolatility)}.`,
      `Коэффициент Sharpe: ${sharpeDescription}; исторический VaR за один интервал при уровне 95% — ${percentFormatter.format(result.valueAtRisk95)}.`
    ].join(" "),
    risks: [
      "Это сценарий с перебалансировкой к сохранённым весам, а не фактическая доходность по сделкам инвестора.",
      result.riskFreeRateMode === "manual"
        ? "Коэффициент Sharpe использует годовую ставку, переданную в запросе."
        : `Коэффициент Sharpe использует ${result.benchmarkRate?.sourceCode} для ${result.benchmarkRate?.currencyCode}; применённые фиксации сохранены в результатах.`,
      "Исторический VaR основан на прошлых наблюдениях и не ограничивает возможный убыток.",
      "Годовые показатели используют условное число 252 интервала в году; интерпретация предполагает сопоставимые интервалы котировок."
    ],
    recommendations: []
  };
}

const aiDisclaimer =
  "Это автоматическая интерпретация результатов расчёта, а не индивидуальная инвестиционная рекомендация.";

function toAIProviderInput(result: PortfolioAnalysisResult): AIProviderInput {
  return {
    locale: "ru",
    metrics: {
      from: result.from,
      through: result.through,
      periodReturn: result.periodReturn,
      annualizedReturn: result.annualizedReturn,
      annualizedVolatility: result.annualizedVolatility,
      sharpeRatio: result.sharpeRatio ?? "not_available",
      valueAtRisk95: result.valueAtRisk95,
      concentrationIndex: result.concentrationIndex,
      diversificationIndex: result.diversificationIndex,
      commonQuoteDateCount: result.commonQuoteDateCount,
      dailyReturnObservationCount: result.dailyReturnObservationCount,
      riskFreeRateMode: result.riskFreeRateMode,
      benchmarkSource: result.benchmarkRate?.sourceCode ?? "none",
      benchmarkCurrency: result.benchmarkRate?.currencyCode ?? "none"
    }
  };
}

function toExternalInterpretation(
  output: { summary: string; risks: string[]; recommendations: string[]; source: string }
): PortfolioAnalysisInterpretation | null {
  if (
    typeof output.summary !== "string" || output.summary.trim() === "" ||
    !Array.isArray(output.risks) || !Array.isArray(output.recommendations) ||
    output.risks.some((risk) => typeof risk !== "string" || risk.trim() === "") ||
    output.recommendations.some((item) => typeof item !== "string" || item.trim() === "")
  ) {
    return null;
  }
  const recommendations = [...output.recommendations];
  if (!recommendations.includes(aiDisclaimer)) {
    recommendations.push(aiDisclaimer);
  }
  return {
    locale: "ru",
    source: output.source === "external" ? "external" : "deterministic",
    summary: output.summary.trim(),
    risks: output.risks.map((risk) => risk.trim()).slice(0, 12),
    recommendations: recommendations.slice(0, 12)
  };
}

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseAnnualRiskFreeRate(value: string): number {
  if (!annualRatePattern.test(value)) {
    throw new InvalidPortfolioAnalysisRequestError();
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= -1 || parsed > 1) {
    throw new InvalidPortfolioAnalysisRequestError();
  }
  return parsed;
}

function validateInput(input: PortfolioAnalysisInput): number | null {
  if (
    !isValidDate(input.from) ||
    !isValidDate(input.through) ||
    input.from >= input.through
  ) {
    throw new InvalidPortfolioAnalysisRequestError();
  }
  const periodDays = (
    new Date(`${input.through}T00:00:00.000Z`).getTime() -
    new Date(`${input.from}T00:00:00.000Z`).getTime()
  ) / 86_400_000;
  if (periodDays > maximumAnalysisPeriodDays) {
    throw new InvalidPortfolioAnalysisRequestError();
  }
  const mode = input.riskFreeRateMode ?? "manual";
  if (mode === "manual") {
    if (input.annualRiskFreeRate === undefined) {
      throw new InvalidPortfolioAnalysisRequestError();
    }
    return parseAnnualRiskFreeRate(input.annualRiskFreeRate);
  }
  if (mode === "benchmark" && input.annualRiskFreeRate === undefined) {
    return null;
  }
  throw new InvalidPortfolioAnalysisRequestError();
}

function roundMetric(value: number): number {
  if (!Number.isFinite(value)) {
    throw new InvalidPortfolioAnalysisDataError();
  }
  return Number(value.toFixed(metricPrecision));
}

function selectedQuoteSources(
  quotes: Awaited<ReturnType<HistoricalQuoteRepository["listForAssets"]>>
): { code: string; name: string }[] {
  const sources = new Map<string, { code: string; name: string }>();
  for (const quote of quotes) {
    sources.set(quote.source.code, {
      code: quote.source.code,
      name: quote.source.name
    });
  }
  return [...sources.values()].sort((left, right) =>
    left.code.localeCompare(right.code)
  );
}

function mergePrivateQuoteFallback(
  sharedQuotes: Awaited<ReturnType<HistoricalQuoteRepository["listForAssets"]>>,
  privateQuotes: Awaited<ReturnType<PrivateHistoricalQuoteRepository["listForUserAssets"]>>
): Awaited<ReturnType<HistoricalQuoteRepository["listForAssets"]>> {
  const selected = new Map<string, (typeof sharedQuotes)[number]>();
  for (const quote of sharedQuotes) {
    selected.set(`${quote.assetId}\u0000${quote.tradeDate}`, quote);
  }
  for (const quote of privateQuotes) {
    const key = `${quote.assetId}\u0000${quote.tradeDate}`;
    if (!selected.has(key)) {
      selected.set(key, quote);
    }
  }
  return [...selected.values()].sort((left, right) =>
    left.tradeDate.localeCompare(right.tradeDate) ||
    left.assetId.localeCompare(right.assetId)
  );
}

function alignedQuoteDates(
  portfolio: PortfolioView,
  quotes: Awaited<ReturnType<HistoricalQuoteRepository["listForAssets"]>>
): { dates: string[]; closesByAsset: Map<string, Map<string, number>> } {
  const closesByAsset = new Map<string, Map<string, number>>();
  for (const position of portfolio.positions) {
    closesByAsset.set(position.asset.id, new Map());
  }
  for (const quote of quotes) {
    const close = Number(quote.closePrice);
    if (!Number.isFinite(close) || close <= 0) {
      throw new InvalidPortfolioAnalysisDataError();
    }
    closesByAsset.get(quote.assetId)?.set(quote.tradeDate, close);
  }

  if ([...closesByAsset.values()].some((closes) => closes.size === 0)) {
    throw new InsufficientPortfolioHistoryError();
  }

  const allDates = new Set(
    [...closesByAsset.values()].flatMap((closes) => [...closes.keys()])
  );
  const dates = [...allDates].sort();
  if (dates.some((date) =>
    portfolio.positions.some((position) =>
      !closesByAsset.get(position.asset.id)?.has(date)
    )
  )) {
    throw new MisalignedPortfolioQuoteHistoryError();
  }
  return { dates, closesByAsset };
}

function calculateMetrics(
  input: PortfolioAnalysisInput,
  portfolio: PortfolioView,
  dates: readonly string[],
  closesByAsset: Map<string, Map<string, number>>,
  riskFreeRateMode: "manual" | "benchmark",
  annualRiskFreeRate: number | null,
  benchmarkIntervalReturns: readonly number[] | null,
  benchmarkRate: PortfolioAnalysisResult["benchmarkRate"],
  quoteSources: PortfolioAnalysisResult["quoteSources"]
): PortfolioAnalysisResult {
  if (dates.length - 1 < minimumReturnObservations) {
    throw new InsufficientPortfolioHistoryError();
  }

  const dailyReturns: number[] = [];
  for (let dateIndex = 1; dateIndex < dates.length; dateIndex++) {
    const previousDate = dates[dateIndex - 1]!;
    const currentDate = dates[dateIndex]!;
    let portfolioReturn = 0;
    for (const position of portfolio.positions) {
      const closes = closesByAsset.get(position.asset.id);
      const previousClose = closes?.get(previousDate);
      const currentClose = closes?.get(currentDate);
      if (previousClose === undefined || currentClose === undefined) {
        throw new InvalidPortfolioAnalysisDataError();
      }
      portfolioReturn += Number(position.weight) / 100 * (currentClose / previousClose - 1);
    }
    if (!Number.isFinite(portfolioReturn) || portfolioReturn <= -1) {
      throw new InvalidPortfolioAnalysisDataError();
    }
    dailyReturns.push(portfolioReturn);
  }

  const meanDailyReturn = dailyReturns.reduce((sum, value) => sum + value, 0) /
    dailyReturns.length;
  const squaredDeviations = dailyReturns.map((value) =>
    (value - meanDailyReturn) ** 2
  );
  const dailyVolatility = Math.sqrt(
    squaredDeviations.reduce((sum, value) => sum + value, 0) /
    (dailyReturns.length - 1)
  );
  const annualizedVolatility = dailyVolatility * Math.sqrt(tradingDaysPerYear);
  const riskFreeReturns = riskFreeRateMode === "manual"
    ? dailyReturns.map(() =>
        (1 + annualRiskFreeRate!) ** (1 / tradingDaysPerYear) - 1
      )
    : benchmarkIntervalReturns;
  if (!riskFreeReturns || riskFreeReturns.length !== dailyReturns.length) {
    throw new InvalidPortfolioAnalysisDataError();
  }
  const dailyDifferentialReturns = dailyReturns.map((value, index) =>
    value - riskFreeReturns[index]!
  );
  const meanDailyDifferentialReturn = dailyDifferentialReturns.reduce(
    (sum, value) => sum + value,
    0
  ) / dailyDifferentialReturns.length;
  const sharpeRatio = dailyVolatility === 0
    ? null
    : (meanDailyDifferentialReturn / dailyVolatility) *
      Math.sqrt(tradingDaysPerYear);

  let growth = 1;
  for (const dailyReturn of dailyReturns) {
    growth *= 1 + dailyReturn;
    if (!Number.isFinite(growth)) {
      throw new InvalidPortfolioAnalysisDataError();
    }
  }
  const periodReturn = growth - 1;
  const annualizedReturn = growth ** (tradingDaysPerYear / dailyReturns.length) - 1;

  const sortedReturns = [...dailyReturns].sort((left, right) => left - right);
  const tailObservations = Math.ceil(0.05 * sortedReturns.length);
  const lowerTailReturn = sortedReturns[Math.max(0, tailObservations - 1)]!;
  const concentrationIndex = portfolio.positions.reduce(
    (sum, position) => sum + (Number(position.weight) / 100) ** 2,
    0
  );

  return {
    portfolioId: input.portfolioId,
    methodology: "fixed_weight_rebalanced_scenario",
    positionWeights: portfolio.positions.map((position) => ({
      assetId: position.asset.id,
      ticker: position.asset.ticker,
      weight: position.weight
    })),
    quoteSources,
    from: input.from,
    through: input.through,
    riskFreeRateMode,
    annualRiskFreeRate: annualRiskFreeRate === null ? null : input.annualRiskFreeRate!,
    benchmarkRate,
    commonQuoteDateCount: dates.length,
    dailyReturnObservationCount: dailyReturns.length,
    periodReturn: roundMetric(periodReturn),
    annualizedReturn: roundMetric(annualizedReturn),
    annualizedVolatility: roundMetric(annualizedVolatility),
    sharpeRatio: sharpeRatio === null ? null : roundMetric(sharpeRatio),
    valueAtRisk95: roundMetric(Math.max(0, -lowerTailReturn)),
    concentrationIndex: roundMetric(concentrationIndex),
    diversificationIndex: roundMetric(1 - concentrationIndex)
  };
}

export class PortfolioAnalysisService {
  constructor(
    private readonly portfolios: PortfolioRepository,
    private readonly quotes: HistoricalQuoteRepository,
    private readonly privateQuotes: PrivateHistoricalQuoteRepository,
    private readonly analyses: PortfolioAnalysisRepository,
    private readonly benchmarkRates: BenchmarkRateRepository,
    private readonly aiProvider?: AIProvider
  ) {}

  async analyze(input: PortfolioAnalysisInput): Promise<SavedPortfolioAnalysis> {
    const annualRiskFreeRate = validateInput(input);
    const riskFreeRateMode = input.riskFreeRateMode ?? "manual";
    const portfolio = await this.portfolios.findOwnedBy(input.userId, input.portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    if (portfolio.positions.some(
      (position) => position.asset.currency.code !== portfolio.baseCurrency.code
    )) {
      throw new UnsupportedPortfolioCurrencyError();
    }
    if (
      riskFreeRateMode === "benchmark" &&
      portfolio.baseCurrency.code !== "RUB" &&
      portfolio.baseCurrency.code !== "USD" &&
      portfolio.baseCurrency.code !== "EUR"
    ) {
      throw new UnsupportedBenchmarkRateCurrencyError();
    }

    const sharedQuotes = await this.quotes.listForAssets(
      portfolio.positions.map(({ asset }) => asset.id),
      input.from,
      input.through
    );
    const privateQuotes = await this.privateQuotes.listForUserAssets(
      input.userId,
      portfolio.positions.map(({ asset }) => asset.id),
      input.from,
      input.through
    );
    const quotes = mergePrivateQuoteFallback(sharedQuotes, privateQuotes);
    const history = alignedQuoteDates(portfolio, quotes);
    let benchmarkIntervalReturns: readonly number[] | null = null;
    let benchmarkRate: PortfolioAnalysisResult["benchmarkRate"] = null;
    if (riskFreeRateMode === "benchmark") {
      const currencyCode = portfolio.baseCurrency.code;
      if (currencyCode !== "RUB" && currencyCode !== "USD" && currencyCode !== "EUR") {
        throw new UnsupportedBenchmarkRateCurrencyError();
      }
      const observations = await this.benchmarkRates.listObservations(currencyCode, {
        from: benchmarkRateQueryStart(history.dates[0]!),
        through: history.dates[history.dates.length - 1]!
      });
      const accrual = calculateBenchmarkAccrual(
        currencyCode,
        history.dates,
        observations
      );
      benchmarkIntervalReturns = accrual.intervalReturns;
      benchmarkRate = accrual.assumption;
    }
    const result = calculateMetrics(
      input,
      portfolio,
      history.dates,
      history.closesByAsset,
      riskFreeRateMode,
      annualRiskFreeRate,
      benchmarkIntervalReturns,
      benchmarkRate,
      selectedQuoteSources(quotes)
    );
    const interpretation = await this.buildInterpretation(result);
    return this.analyses.saveCompleted(result, interpretation);
  }

  private async buildInterpretation(
    result: PortfolioAnalysisResult
  ): Promise<PortfolioAnalysisInterpretation> {
    if (this.aiProvider) {
      try {
        const output = await this.aiProvider.explain(toAIProviderInput(result));
        const interpretation = toExternalInterpretation(output);
        if (interpretation) {
          return interpretation;
        }
      } catch {
        // AI explanation is auxiliary; fall back to the deterministic text.
      }
    }
    return createInterpretation(result);
  }

  async listOwnedAnalyses(
    userId: string,
    portfolioId: string,
    limit: number,
    cursor?: string
  ): Promise<PortfolioAnalysisPage> {
    const portfolio = await this.portfolios.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    return this.analyses.listCompletedForPortfolio(portfolioId, limit, cursor);
  }
}
