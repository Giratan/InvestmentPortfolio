import type { SavedPortfolioAnalysis } from "./PortfolioAnalysisTypes.js";

export interface PortfolioReportDocumentContent {
  title: string;
  period: string;
  disclaimer: string;
  metrics: readonly { label: string; value: string }[];
  positions: readonly { ticker: string; weight: string }[];
  quoteSources: readonly string[];
  benchmarkFixings: readonly {
    effectiveDate: string;
    annualRatePercent: string;
    sourceUrl: string;
    fetchedAt: string;
  }[];
  benchmarkDescription: string | null;
  summary: string;
  risks: readonly string[];
  analysisId: string;
  createdAt: string;
}

const percentFormatter = new Intl.NumberFormat("ru-RU", {
  style: "percent",
  maximumFractionDigits: 2
});
const decimalFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 4
});

function benchmarkDayCountLabel(
  dayCountBasis: NonNullable<SavedPortfolioAnalysis["benchmarkRate"]>["dayCountBasis"]
): string {
  return typeof dayCountBasis === "number" ? `ACT/${dayCountBasis}` : dayCountBasis;
}

function benchmarkRateLabel(analysis: SavedPortfolioAnalysis): string {
  if (!analysis.benchmarkRate) {
    throw new Error("Benchmark assumptions are missing for benchmark-mode analysis.");
  }
  return `Benchmark ${analysis.benchmarkRate.sourceCode} (${analysis.benchmarkRate.currencyCode}), ${benchmarkDayCountLabel(analysis.benchmarkRate.dayCountBasis)}`;
}

export function createPortfolioReportContent(
  analysis: SavedPortfolioAnalysis
): PortfolioReportDocumentContent {
  return {
    title: "Отчёт по анализу инвестиционного портфеля",
    period: `${analysis.from} — ${analysis.through}`,
    disclaimer: "Модельный сценарий с фиксированными весами и периодической " +
      "перебалансировкой. Отчёт не отражает фактическую доходность сделок и не " +
      "является инвестиционной рекомендацией.",
    metrics: [
      { label: "Метод", value: analysis.methodology },
      { label: "Доходность за период", value: percentFormatter.format(analysis.periodReturn) },
      {
        label: "Геометрическая доходность в пересчёте на год",
        value: percentFormatter.format(analysis.annualizedReturn)
      },
      {
        label: "Годовая волатильность",
        value: percentFormatter.format(analysis.annualizedVolatility)
      },
      {
        label: "Коэффициент Sharpe",
        value: analysis.sharpeRatio === null
          ? "не рассчитан"
          : decimalFormatter.format(analysis.sharpeRatio)
      },
      {
        label: "Исторический VaR за один интервал, 95%",
        value: percentFormatter.format(analysis.valueAtRisk95)
      },
      {
        label: "Концентрация (HHI, шкала 0–1)",
        value: decimalFormatter.format(analysis.concentrationIndex)
      },
      {
        label: "Диверсификация (1 − HHI)",
        value: decimalFormatter.format(analysis.diversificationIndex)
      },
      {
        label: analysis.riskFreeRateMode === "manual"
          ? "Безрисковая ставка (годовая, задана в запросе)"
          : "Режим безрисковой ставки",
        value: analysis.riskFreeRateMode === "manual"
          ? percentFormatter.format(Number(analysis.annualRiskFreeRate))
          : benchmarkRateLabel(analysis)
      },
      {
        label: "Общие даты котировок / наблюдения доходности",
        value: `${analysis.commonQuoteDateCount} / ${analysis.dailyReturnObservationCount}`
      }
    ],
    positions: analysis.positionWeights.map((position) => ({
      ticker: position.ticker,
      weight: `${position.weight}%`
    })),
    quoteSources: analysis.quoteSources.map((source) => `${source.name} (${source.code})`),
    benchmarkDescription: analysis.benchmarkRate
      ? `${analysis.benchmarkRate.sourceCode} (${analysis.benchmarkRate.currencyCode}); ${benchmarkDayCountLabel(analysis.benchmarkRate.dayCountBasis)}`
      : null,
    benchmarkFixings: analysis.benchmarkRate?.fixings ?? [],
    summary: analysis.interpretation?.summary ??
      "Детерминированная интерпретация для этого анализа отсутствует.",
    risks: analysis.interpretation?.risks.length
      ? analysis.interpretation.risks
      : ["Для этого анализа отдельные методические оговорки не сохранены."],
    analysisId: analysis.analysisId,
    createdAt: analysis.createdAt
  };
}
