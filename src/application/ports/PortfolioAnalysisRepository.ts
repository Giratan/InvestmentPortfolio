import type {
  PortfolioAnalysisPage,
  PortfolioAnalysisInterpretation,
  PortfolioAnalysisResult,
  SavedPortfolioAnalysis
} from "../portfolio/PortfolioAnalysisTypes.js";

export interface PortfolioAnalysisRepository {
  saveCompleted(
    result: PortfolioAnalysisResult,
    interpretation: PortfolioAnalysisInterpretation
  ): Promise<SavedPortfolioAnalysis>;
  listCompletedForPortfolio(
    portfolioId: string,
    limit: number,
    cursor?: string
  ): Promise<PortfolioAnalysisPage>;
  countCompletedForPortfolio(portfolioId: string): Promise<number>;
  findCompletedByIdForPortfolio(
    portfolioId: string,
    analysisId: string
  ): Promise<SavedPortfolioAnalysis | null>;
}
