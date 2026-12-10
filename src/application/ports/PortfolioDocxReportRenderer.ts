import type { PortfolioReportDocumentContent } from "../portfolio/PortfolioReportContent.js";

export interface PortfolioDocxReportRenderer {
  render(content: PortfolioReportDocumentContent): Promise<Uint8Array>;
}
