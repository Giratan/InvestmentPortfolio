export interface PortfolioAnalysisInput {
  userId: string;
  portfolioId: string;
  from: string;
  through: string;
  riskFreeRateMode?: "manual" | "benchmark";
  annualRiskFreeRate?: string;
}

export interface BenchmarkRateFixingProvenance {
  effectiveDate: string;
  annualRatePercent: string;
  sourceUrl: string;
  fetchedAt: string;
}

export type BenchmarkDayCountBasis =
  | "ACT/360"
  | "ACT/ACT (365/366)"
  | 360
  | 365;

export interface BenchmarkRateAssumption {
  currencyCode: "RUB" | "USD" | "EUR";
  sourceCode: "RUONIA" | "SOFR" | "ESTR";
  dayCountBasis: BenchmarkDayCountBasis;
  fixings: readonly BenchmarkRateFixingProvenance[];
}

export interface PortfolioAnalysisResult {
  portfolioId: string;
  methodology: "fixed_weight_rebalanced_scenario";
  positionWeights: readonly {
    assetId: string;
    ticker: string;
    weight: string;
  }[];
  quoteSources: readonly { code: string; name: string }[];
  from: string;
  through: string;
  riskFreeRateMode: "manual" | "benchmark";
  annualRiskFreeRate: string | null;
  benchmarkRate: BenchmarkRateAssumption | null;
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

export interface PortfolioAnalysisInterpretation {
  locale: "ru";
  source: "deterministic" | "external";
  summary: string;
  risks: readonly string[];
  recommendations: readonly string[];
}

export interface SavedPortfolioAnalysis extends PortfolioAnalysisResult {
  analysisId: string;
  createdAt: string;
  interpretation: PortfolioAnalysisInterpretation | null;
}

export interface PortfolioAnalysisPage {
  items: readonly SavedPortfolioAnalysis[];
  nextCursor: string | null;
}
