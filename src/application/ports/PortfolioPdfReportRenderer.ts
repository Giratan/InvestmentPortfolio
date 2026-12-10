import type { PortfolioReportDocumentContent } from "../portfolio/PortfolioReportContent.js";

export interface PortfolioPdfReportRenderer {
  render(content: PortfolioReportDocumentContent): Promise<Uint8Array>;
}
