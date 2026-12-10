import type {
  AIActivityProviderInput,
  AIActivityProviderOutput,
  AIProvider,
  AIProviderInput,
  AIProviderOutput
} from "../../application/ports/AIProvider.js";

export class DeterministicAIProvider implements AIProvider {
  async explain(input: AIProviderInput): Promise<AIProviderOutput> {
    const risks = Object.entries(input.metrics).length === 0
      ? ["Недостаточно данных для интерпретации."]
      : ["Результаты основаны только на выбранных исторических данных."];

    return {
      summary: input.locale === "ru"
        ? "Получены расчетные показатели инвестиционного портфеля."
        : "Calculated investment portfolio metrics are available.",
      risks,
      recommendations: [
        input.locale === "ru"
          ? "Проверьте качество исходных котировок и параметры периода анализа."
          : "Verify quote quality and the selected analysis period."
      ],
      source: "deterministic"
    };
  }

  async explainActivity(
    input: AIActivityProviderInput
  ): Promise<AIActivityProviderOutput> {
    const ru = input.locale === "ru";
    const stats = input.stats;
    const portfolios = Number(stats.portfoliosTotal ?? 0);
    const analyses = Number(stats.analysesTotal ?? 0);
    const events = Number(stats.eventsTotal ?? 0);
    const logins = Number(stats.loginsTotal ?? 0);

    const summary = ru
      ? `Сводка активности: ${portfolios} портфел${ruPlural(portfolios, "", "я", "ей")}, ` +
        `${analyses} завершённых анализ${ruPluralAnalyses(analyses)}, ` +
        `${events} событий, ${logins} входов.`
      : `Activity summary: ${portfolios} portfolios, ${analyses} completed analyses, ` +
        `${events} events, ${logins} logins.`;

    const observations: string[] = [];
    if (stats.latestAnalysisAt && stats.latestAnalysisAt !== "none") {
      observations.push(
        ru
          ? `Последний анализ: ${String(stats.latestAnalysisAt)}.`
          : `Latest analysis: ${String(stats.latestAnalysisAt)}.`
      );
    }
    const sharpe = stats.averageSharpeRatio;
    if (typeof sharpe === "number") {
      observations.push(
        ru
          ? `Средний Sharpe по последним анализам: ${sharpe}.`
          : `Average Sharpe across latest analyses: ${sharpe}.`
      );
    }
    if (stats.daysSinceLastActivity !== "unknown") {
      observations.push(
        ru
          ? `Дней с последней активности: ${String(stats.daysSinceLastActivity)}.`
          : `Days since last activity: ${String(stats.daysSinceLastActivity)}.`
      );
    }
    if (observations.length === 0) {
      observations.push(
        ru
          ? "Достаточно данных для детальной статистики пока нет."
          : "Not enough data for detailed statistics yet."
      );
    }

    return {
      summary,
      observations,
      recommendations: [
        ru
          ? "Проверяйте качество котировок и регулярно пересматривайте анализы."
          : "Verify quote quality and review analyses regularly."
      ],
      source: "deterministic"
    };
  }
}

function ruPlural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return one;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return few;
  }
  return many;
}

function ruPluralAnalyses(count: number): string {
  return ruPlural(count, "", "а", "ов");
}
