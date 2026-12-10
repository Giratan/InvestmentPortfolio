export interface UserActivityInsightsNarrative {
  summary: string;
  observations: readonly string[];
  recommendations: readonly string[];
  source: "deterministic" | "external";
}

export interface UserActivityInsights {
  generatedAt: string;
  window: {
    eventsAnalysed: number;
    truncated: boolean;
  };
  portfolios: {
    total: number;
    positionsTotal: number;
    withAnalyses: number;
  };
  analyses: {
    total: number;
    latestAt: string | null;
    averagePeriodReturn: number | null;
    averageAnnualizedReturn: number | null;
    averageAnnualizedVolatility: number | null;
    averageSharpeRatio: number | null;
    averageValueAtRisk95: number | null;
    averageDiversificationIndex: number | null;
  };
  activity: {
    eventsTotal: number;
    byAction: Record<string, number>;
    firstEventAt: string | null;
    lastEventAt: string | null;
  };
  narrative: UserActivityInsightsNarrative;
}
