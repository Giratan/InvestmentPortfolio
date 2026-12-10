import type { PortfolioAnalysisRepository } from "../ports/PortfolioAnalysisRepository.js";
import type { PortfolioDocxReportRenderer } from "../ports/PortfolioDocxReportRenderer.js";
import type { PortfolioPdfReportRenderer } from "../ports/PortfolioPdfReportRenderer.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { PortfolioReportRepository } from "../ports/PortfolioReportRepository.js";
import { PortfolioAnalysisNotFoundError } from "./PortfolioAnalysisErrors.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";
import { PortfolioReportNotFoundError } from "./PortfolioReportErrors.js";
import { createPortfolioReportContent } from "./PortfolioReportContent.js";
import type { SavedPortfolioAnalysis } from "./PortfolioAnalysisTypes.js";
import type {
  GeneratedDocxPortfolioReport,
  GeneratedHtmlPortfolioReport,
  GeneratedPdfPortfolioReport,
  SavedHtmlPortfolioReport
} from "./PortfolioReportTypes.js";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

function renderHtmlReport(
  content: ReturnType<typeof createPortfolioReportContent>
): string {
  const metricRows = content.metrics.map(({ label, value }) =>
    `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`
  ).join("");
  const positions = content.positions.map((position) =>
    `<tr><td>${escapeHtml(position.ticker)}</td><td>${escapeHtml(position.weight)}</td></tr>`
  ).join("");
  const sources = content.quoteSources.length
    ? `<ul>${content.quoteSources.map((source) => `<li>${escapeHtml(source)}</li>`).join("")}</ul>`
    : "<p>Источники не указаны.</p>";
  const risks = `<ul>${content.risks.map((risk) => `<li>${escapeHtml(risk)}</li>`).join("")}</ul>`;
  const benchmarkRates = content.benchmarkDescription
    ? `<h2>Происхождение benchmark-ставки</h2>
  <p>${escapeHtml(content.benchmarkDescription)}</p>
  <table>
    <thead><tr><th>Дата фиксации</th><th>Ставка, % годовых</th><th>Источник</th><th>Загружено</th></tr></thead>
    <tbody>${content.benchmarkFixings.map((fixing) =>
      `<tr><td>${escapeHtml(fixing.effectiveDate)}</td><td>${escapeHtml(fixing.annualRatePercent)}</td><td>${escapeHtml(fixing.sourceUrl)}</td><td>${escapeHtml(fixing.fetchedAt)}</td></tr>`
    ).join("")}</tbody>
  </table>`
    : "";

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(content.title)}</title>
  <style>
    body { font-family: system-ui, sans-serif; line-height: 1.5; margin: 2rem auto; max-width: 860px; padding: 0 1rem; color: #202124; }
    h1, h2 { line-height: 1.2; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border-bottom: 1px solid #ccc; padding: .5rem; text-align: left; }
    th { background: #f3f4f6; }
    td { overflow-wrap: anywhere; }
    .notice { border-left: 4px solid #9a6700; padding: .5rem 1rem; background: #fff8c5; }
    @media print { body { margin: 0; max-width: none; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(content.title)}</h1>
  <p>Период: ${escapeHtml(content.period)}</p>
  <p class="notice">${escapeHtml(content.disclaimer)}</p>

  <h2>Показатели</h2>
  <table>
    <tbody>${metricRows}</tbody>
  </table>

  <h2>Веса сценария на момент расчёта</h2>
  <table>
    <thead><tr><th>Актив</th><th>Вес</th></tr></thead>
    <tbody>${positions || "<tr><td colspan=\"2\">Нет данных</td></tr>"}</tbody>
  </table>

  <h2>Источники котировок</h2>
  ${sources}

  ${benchmarkRates}

  <h2>Детерминированная интерпретация</h2>
  <p>${escapeHtml(content.summary)}</p>
  ${risks}
  <p>Инвестиционные рекомендации автоматически не формируются.</p>

  <footer><small>ID анализа: ${escapeHtml(content.analysisId)}. Создано: ${escapeHtml(content.createdAt)}.</small></footer>
</body>
</html>`;
}

export class PortfolioReportService {
  constructor(
    private readonly portfolios: PortfolioRepository,
    private readonly analyses: PortfolioAnalysisRepository,
    private readonly reports: PortfolioReportRepository,
    private readonly docxRenderer: PortfolioDocxReportRenderer,
    private readonly pdfRenderer: PortfolioPdfReportRenderer
  ) {}

  async generateHtml(
    userId: string,
    portfolioId: string,
    analysisId: string
  ): Promise<GeneratedHtmlPortfolioReport> {
    const analysis = await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const content = createPortfolioReportContent(analysis);
    const html = renderHtmlReport(content);
    const saved: SavedHtmlPortfolioReport = await this.reports.saveHtml({
      analysisId,
      title: `Отчёт по анализу ${analysis.from} — ${analysis.through}`,
      html
    });
    return { ...saved, html };
  }

  async downloadHtml(
    userId: string,
    portfolioId: string,
    analysisId: string,
    reportId: string
  ): Promise<GeneratedHtmlPortfolioReport> {
    await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const report = await this.reports.findHtml(analysisId, reportId);
    if (!report) {
      throw new PortfolioReportNotFoundError();
    }
    return report;
  }

  async generateDocx(
    userId: string,
    portfolioId: string,
    analysisId: string
  ): Promise<GeneratedDocxPortfolioReport> {
    const analysis = await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const content = createPortfolioReportContent(analysis);
    const bytes = await this.docxRenderer.render(content);
    const saved = await this.reports.saveDocx({
      analysisId,
      title: `Отчёт по анализу ${analysis.from} — ${analysis.through}`,
      bytes
    });
    return { ...saved, bytes };
  }

  async downloadDocx(
    userId: string,
    portfolioId: string,
    analysisId: string,
    reportId: string
  ): Promise<GeneratedDocxPortfolioReport> {
    await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const report = await this.reports.findDocx(analysisId, reportId);
    if (!report) {
      throw new PortfolioReportNotFoundError();
    }
    return report;
  }

  async generatePdf(
    userId: string,
    portfolioId: string,
    analysisId: string
  ): Promise<GeneratedPdfPortfolioReport> {
    const analysis = await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const content = createPortfolioReportContent(analysis);
    const bytes = await this.pdfRenderer.render(content);
    const saved = await this.reports.savePdf({
      analysisId,
      title: `Отчёт по анализу ${analysis.from} — ${analysis.through}`,
      bytes
    });
    return { ...saved, bytes };
  }

  async downloadPdf(
    userId: string,
    portfolioId: string,
    analysisId: string,
    reportId: string
  ): Promise<GeneratedPdfPortfolioReport> {
    await this.findOwnedAnalysis(userId, portfolioId, analysisId);
    const report = await this.reports.findPdf(analysisId, reportId);
    if (!report) {
      throw new PortfolioReportNotFoundError();
    }
    return report;
  }

  private async findOwnedAnalysis(
    userId: string,
    portfolioId: string,
    analysisId: string
  ): Promise<SavedPortfolioAnalysis> {
    const portfolio = await this.portfolios.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }

    const analysis = await this.analyses.findCompletedByIdForPortfolio(
      portfolioId,
      analysisId
    );
    if (!analysis) {
      throw new PortfolioAnalysisNotFoundError();
    }
    return analysis;
  }
}
