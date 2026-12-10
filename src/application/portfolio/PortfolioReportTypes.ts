export interface SaveHtmlPortfolioReportInput {
  analysisId: string;
  title: string;
  html: string;
}

export interface SavedHtmlPortfolioReport {
  reportId: string;
  analysisId: string;
  title: string;
  createdAt: string;
}

export interface GeneratedHtmlPortfolioReport extends SavedHtmlPortfolioReport {
  html: string;
}

export interface SaveDocxPortfolioReportInput {
  analysisId: string;
  title: string;
  bytes: Uint8Array;
}

export interface SavedDocxPortfolioReport {
  reportId: string;
  analysisId: string;
  title: string;
  createdAt: string;
}

export interface GeneratedDocxPortfolioReport extends SavedDocxPortfolioReport {
  bytes: Uint8Array;
}

export interface SavePdfPortfolioReportInput {
  analysisId: string;
  title: string;
  bytes: Uint8Array;
}

export interface SavedPdfPortfolioReport {
  reportId: string;
  analysisId: string;
  title: string;
  createdAt: string;
}

export interface GeneratedPdfPortfolioReport extends SavedPdfPortfolioReport {
  bytes: Uint8Array;
}
