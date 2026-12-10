import type {
  SaveDocxPortfolioReportInput,
  SaveHtmlPortfolioReportInput,
  SavePdfPortfolioReportInput,
  SavedDocxPortfolioReport,
  SavedHtmlPortfolioReport,
  SavedPdfPortfolioReport
} from "../portfolio/PortfolioReportTypes.js";

export interface PortfolioReportRepository {
  saveHtml(input: SaveHtmlPortfolioReportInput): Promise<SavedHtmlPortfolioReport>;
  saveDocx(input: SaveDocxPortfolioReportInput): Promise<SavedDocxPortfolioReport>;
  savePdf(input: SavePdfPortfolioReportInput): Promise<SavedPdfPortfolioReport>;
  findHtml(
    analysisId: string,
    reportId: string
  ): Promise<(SavedHtmlPortfolioReport & { html: string }) | null>;
  findDocx(
    analysisId: string,
    reportId: string
  ): Promise<(SavedDocxPortfolioReport & { bytes: Uint8Array }) | null>;
  findPdf(
    analysisId: string,
    reportId: string
  ): Promise<(SavedPdfPortfolioReport & { bytes: Uint8Array }) | null>;
}
