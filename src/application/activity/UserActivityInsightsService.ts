import type { AIProvider, AIActivityProviderInput } from "../ports/AIProvider.js";
import type { AuditEventRepository } from "../ports/AuditEventRepository.js";
import type { AuditEventView } from "../audit/AuditTypes.js";
import type { PortfolioAnalysisRepository } from "../ports/PortfolioAnalysisRepository.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { SavedPortfolioAnalysis } from "../portfolio/PortfolioAnalysisTypes.js";
import type {
  UserActivityInsights,
  UserActivityInsightsNarrative
} from "./UserActivityInsightsTypes.js";

const eventsPageSize = 100;
const maxEventsAnalysed = 1_000;
const metricPrecision = 8;

const nonAdvisoryDisclaimer =
  "Это автоматическая сводка активности и результатов расчётов, а не индивидуальная инвестиционная рекомендация.";

function average(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sum = values.reduce((total, value) => total + value, 0);
  return Number((sum / values.length).toFixed(metricPrecision));
}

function roundMetric(value: number | null): number | string {
  return value === null ? "unavailable" : Number(value.toFixed(6));
}

function buildDeterministicNarrative(
  stats: Readonly<Record<string, number | string>>
): UserActivityInsightsNarrative {
  const portfolios = Number(stats.portfoliosTotal ?? 0);
  const analyses = Number(stats.analysesTotal ?? 0);
  const events = Number(stats.eventsTotal ?? 0);
  const logins = Number(stats.loginsTotal ?? 0);
  const runs = Number(stats.analysesRunTotal ?? 0);
  const latest = stats.latestAnalysisAt === "none" ? null : String(stats.latestAnalysisAt);

  const summary =
    `За наблюдаемый период у пользователя ${portfolios} портфел${plural(portfolios)} ` +
    `и ${analyses} завершённых анализ${pluralAnalyses(analyses)}; ` +
    `зафиксировано ${events} событий активности, включая ${logins} входов в систему.`;

  const observations: string[] = [];
  if (latest) {
    observations.push(`Последний анализ выполнен ${latest}.`);
  } else {
    observations.push("Завершённых анализов портфеля пока нет.");
  }
  if (runs > 0) {
    observations.push(`Всего запусков анализа: ${runs}.`);
  }
  const reports = Number(stats.reportsGeneratedTotal ?? 0);
  if (reports > 0) {
    observations.push(`Сгенерировано отчётов: ${reports}.`);
  }
  const imports = Number(stats.quoteImportsTotal ?? 0);
  if (imports > 0) {
    observations.push(`Импортировано котировок: ${imports}.`);
  }
  const sharpe = stats.averageSharpeRatio;
  if (typeof sharpe === "number") {
    observations.push(`Средний Sharpe по последним анализам портфелей: ${sharpe}.`);
  }
  const lastEvent = stats.lastEventAt === "unknown" ? null : String(stats.lastEventAt);
  if (lastEvent) {
    observations.push(`Последнее событие активности: ${lastEvent}.`);
  }
  if (observations.length === 0) {
    observations.push("Данных для дополнительных наблюдений пока недостаточно.");
  }

  const recommendations: string[] = [];
  if (analyses === 0 && portfolios > 0) {
    recommendations.push("Портфели созданы, но анализ ещё не запускался — стоит выполнить первый расчёт.");
  }
  if (portfolios === 0) {
    recommendations.push("Портфели не созданы — начните с добавления портфеля и позиций.");
  }
  recommendations.push("Регулярно обновляйте котировки и пересматривайте периоды анализа.");
  recommendations.push(nonAdvisoryDisclaimer);

  return { summary, observations, recommendations, source: "deterministic" };
}

function plural(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return "";
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "я";
  }
  return "ей";
}

function pluralAnalyses(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return "";
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "а";
  }
  return "ов";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item.trim() !== "");
}

function toExternalNarrative(
  output: { summary: string; observations: string[]; recommendations: string[]; source: string }
): UserActivityInsightsNarrative | null {
  if (
    typeof output.summary !== "string" || output.summary.trim() === "" ||
    !isStringArray(output.observations) || !isStringArray(output.recommendations)
  ) {
    return null;
  }
  const recommendations = [...output.recommendations];
  if (!recommendations.includes(nonAdvisoryDisclaimer)) {
    recommendations.push(nonAdvisoryDisclaimer);
  }
  return {
    summary: output.summary.trim(),
    observations: output.observations.map((item) => item.trim()).slice(0, 12),
    recommendations: recommendations.slice(0, 12),
    source: output.source === "external" ? "external" : "deterministic"
  };
}

export class UserActivityInsightsService {
  constructor(
    private readonly portfolios: PortfolioRepository,
    private readonly analyses: PortfolioAnalysisRepository,
    private readonly auditEvents: AuditEventRepository,
    private readonly aiProvider?: AIProvider
  ) {}

  async getInsights(userId: string): Promise<UserActivityInsights> {
    const portfolios = await this.portfolios.listOwnedBy(userId);

    let analysesTotal = 0;
    let portfoliosWithAnalyses = 0;
    const latestAnalyses: SavedPortfolioAnalysis[] = [];
    for (const portfolio of portfolios) {
      const [count, page] = await Promise.all([
        this.analyses.countCompletedForPortfolio(portfolio.id),
        this.analyses.listCompletedForPortfolio(portfolio.id, 1)
      ]);
      analysesTotal += count;
      if (count > 0) {
        portfoliosWithAnalyses += 1;
        const latest = page.items[0];
        if (latest) {
          latestAnalyses.push(latest);
        }
      }
    }

    const { events, truncated } = await this.collectActivityEvents(userId);
    const byAction: Record<string, number> = {};
    for (const event of events) {
      byAction[event.action] = (byAction[event.action] ?? 0) + 1;
    }
    const lastEvent = events[0];
    const firstEvent = events.at(-1);

    const averagePeriodReturn = average(latestAnalyses.map((item) => item.periodReturn));
    const averageAnnualizedReturn = average(latestAnalyses.map((item) => item.annualizedReturn));
    const averageAnnualizedVolatility = average(latestAnalyses.map((item) => item.annualizedVolatility));
    const sharpeValues = latestAnalyses
      .map((item) => item.sharpeRatio)
      .filter((value): value is number => value !== null);
    const averageSharpeRatio = average(sharpeValues);
    const averageValueAtRisk95 = average(latestAnalyses.map((item) => item.valueAtRisk95));
    const averageDiversificationIndex = average(latestAnalyses.map((item) => item.diversificationIndex));
    const latestAnalysisAt = latestAnalyses.reduce<string | null>(
      (latest, item) =>
        latest === null || item.createdAt > latest ? item.createdAt : latest,
      null
    );

    const stats = this.buildStats({
      portfoliosTotal: portfolios.length,
      positionsTotal: portfolios.reduce((total, item) => total + item.positions.length, 0),
      analysesTotal,
      portfoliosWithAnalyses,
      latestAnalysisAt,
      averagePeriodReturn,
      averageAnnualizedReturn,
      averageAnnualizedVolatility,
      averageSharpeRatio,
      averageValueAtRisk95,
      averageDiversificationIndex,
      eventsTotal: events.length,
      truncated,
      byAction,
      firstEventAt: firstEvent?.createdAt ?? null,
      lastEventAt: lastEvent?.createdAt ?? null
    });

    const narrative = await this.buildNarrative(stats);

    return {
      generatedAt: new Date().toISOString(),
      window: {
        eventsAnalysed: events.length,
        truncated
      },
      portfolios: {
        total: portfolios.length,
        positionsTotal: stats.positionsTotal as number,
        withAnalyses: portfoliosWithAnalyses
      },
      analyses: {
        total: analysesTotal,
        latestAt: latestAnalysisAt,
        averagePeriodReturn,
        averageAnnualizedReturn,
        averageAnnualizedVolatility,
        averageSharpeRatio,
        averageValueAtRisk95,
        averageDiversificationIndex
      },
      activity: {
        eventsTotal: events.length,
        byAction,
        firstEventAt: firstEvent?.createdAt ?? null,
        lastEventAt: lastEvent?.createdAt ?? null
      },
      narrative
    };
  }

  private async collectActivityEvents(
    userId: string
  ): Promise<{ events: AuditEventView[]; truncated: boolean }> {
    const events: AuditEventView[] = [];
    let cursor: string | undefined;
    let truncated = false;
    while (events.length < maxEventsAnalysed) {
      const page = await this.auditEvents.list({
        limit: eventsPageSize,
        cursor,
        subjectUserId: userId
      });
      const remaining = maxEventsAnalysed - events.length;
      events.push(...page.items.slice(0, remaining));
      if (!page.nextCursor) {
        break;
      }
      cursor = page.nextCursor;
      if (events.length >= maxEventsAnalysed) {
        truncated = true;
        break;
      }
    }
    return { events, truncated };
  }

  private buildStats(input: {
    portfoliosTotal: number;
    positionsTotal: number;
    analysesTotal: number;
    portfoliosWithAnalyses: number;
    latestAnalysisAt: string | null;
    averagePeriodReturn: number | null;
    averageAnnualizedReturn: number | null;
    averageAnnualizedVolatility: number | null;
    averageSharpeRatio: number | null;
    averageValueAtRisk95: number | null;
    averageDiversificationIndex: number | null;
    eventsTotal: number;
    truncated: boolean;
    byAction: Record<string, number>;
    firstEventAt: string | null;
    lastEventAt: string | null;
  }): Record<string, number | string> {
    const lastEventMs = input.lastEventAt ? Date.parse(input.lastEventAt) : NaN;
    const daysSinceLastActivity = Number.isFinite(lastEventMs)
      ? Math.max(0, Math.floor((Date.now() - lastEventMs) / 86_400_000))
      : "unknown";
    return {
      portfoliosTotal: input.portfoliosTotal,
      positionsTotal: input.positionsTotal,
      analysesTotal: input.analysesTotal,
      portfoliosWithAnalyses: input.portfoliosWithAnalyses,
      latestAnalysisAt: input.latestAnalysisAt ?? "none",
      averagePeriodReturn: roundMetric(input.averagePeriodReturn),
      averageAnnualizedReturn: roundMetric(input.averageAnnualizedReturn),
      averageAnnualizedVolatility: roundMetric(input.averageAnnualizedVolatility),
      averageSharpeRatio: roundMetric(input.averageSharpeRatio),
      averageValueAtRisk95: roundMetric(input.averageValueAtRisk95),
      averageDiversificationIndex: roundMetric(input.averageDiversificationIndex),
      eventsTotal: input.eventsTotal,
      eventsWindowTruncated: input.truncated ? "true" : "false",
      loginsTotal: input.byAction.AUTH_LOGIN ?? 0,
      analysesRunTotal: input.byAction.PORTFOLIO_ANALYSIS_COMPLETED ?? 0,
      reportsGeneratedTotal: input.byAction.ANALYSIS_REPORT_GENERATED ?? 0,
      quoteImportsTotal:
        (input.byAction.QUOTE_IMPORT ?? 0) + (input.byAction.PRIVATE_QUOTE_IMPORT ?? 0),
      portfoliosCreatedTotal: input.byAction.PORTFOLIO_CREATED ?? 0,
      portfoliosUpdatedTotal: input.byAction.PORTFOLIO_UPDATED ?? 0,
      portfoliosDeletedTotal: input.byAction.PORTFOLIO_DELETED ?? 0,
      firstEventAt: input.firstEventAt ?? "unknown",
      lastEventAt: input.lastEventAt ?? "unknown",
      daysSinceLastActivity
    };
  }

  private async buildNarrative(
    stats: Readonly<Record<string, number | string>>
  ): Promise<UserActivityInsightsNarrative> {
    if (this.aiProvider) {
      try {
        const input: AIActivityProviderInput = { locale: "ru", stats };
        const output = await this.aiProvider.explainActivity(input);
        const narrative = toExternalNarrative(output);
        if (narrative) {
          return narrative;
        }
      } catch {
        // AI insights are auxiliary; fall back to deterministic text.
      }
    }
    return buildDeterministicNarrative(stats);
  }
}
