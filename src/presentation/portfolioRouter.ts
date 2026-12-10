import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  InvalidPortfolioDataError,
  PortfolioNotFoundError,
  PortfolioReferenceNotFoundError
} from "../application/portfolio/PortfolioErrors.js";
import {
  InsufficientPortfolioHistoryError,
  InvalidPortfolioAnalysisDataError,
  InvalidPortfolioAnalysisRequestError,
  MissingBenchmarkRateDataError,
  PortfolioAnalysisNotFoundError,
  PortfolioAnalysisCursorNotFoundError,
  MisalignedPortfolioQuoteHistoryError,
  StaleBenchmarkRateDataError,
  UnsupportedBenchmarkRateCurrencyError,
  UnsupportedPortfolioCurrencyError
} from "../application/portfolio/PortfolioAnalysisErrors.js";
import { PortfolioReportNotFoundError } from "../application/portfolio/PortfolioReportErrors.js";
import type { PortfolioAnalysisService } from "../application/portfolio/PortfolioAnalysisService.js";
import type { PortfolioReportService } from "../application/portfolio/PortfolioReportService.js";
import type { PortfolioService } from "../application/portfolio/PortfolioService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const positionSchema = z.object({
  assetId: z.string().trim().min(1).max(191),
  quantity: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  weight: z.string().regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,4})?$/),
  purchasePrice: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  acquiredAt: z.iso.datetime({ offset: true }).optional()
}).strict();

const portfolioSchema = z.object({
  name: z.string().trim().min(1).max(191),
  baseCurrencyId: z.string().trim().min(1).max(191),
  positions: z.array(positionSchema).min(1).max(100)
}).strict();

const portfolioIdSchema = z.string().trim().min(1).max(191);
const analysisSchema = z.object({
  from: z.iso.date(),
  through: z.iso.date(),
  riskFreeRateMode: z.enum(["manual", "benchmark"]).optional(),
  annualRiskFreeRate: z.string().regex(/^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/).optional()
}).strict();
const analysisListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().trim().min(1).max(191).optional()
}).strict();

function respondWithPortfolioError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidPortfolioDataError) {
    sendApiError(request, response, 400, "INVALID_PORTFOLIO_DATA", "Invalid portfolio details.");
    return true;
  }
  if (error instanceof PortfolioNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
    return true;
  }
  if (error instanceof PortfolioReferenceNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_REFERENCE_NOT_FOUND", "A currency or active asset was not found.");
    return true;
  }
  if (error instanceof InvalidPortfolioAnalysisRequestError) {
    sendApiError(request, response, 400, "INVALID_ANALYSIS_REQUEST", "Invalid portfolio analysis request.");
    return true;
  }
  if (error instanceof InsufficientPortfolioHistoryError) {
    sendApiError(request, response, 422, "INSUFFICIENT_PORTFOLIO_HISTORY", "At least 253 synchronized daily quote dates are required.");
    return true;
  }
  if (error instanceof MisalignedPortfolioQuoteHistoryError) {
    sendApiError(request, response, 422, "MISALIGNED_QUOTE_HISTORY", "Portfolio assets must have quotes for the same trading dates.");
    return true;
  }
  if (error instanceof PortfolioAnalysisCursorNotFoundError) {
    sendApiError(request, response, 400, "ANALYSIS_CURSOR_NOT_FOUND", "Portfolio analysis cursor was not found.");
    return true;
  }
  if (error instanceof PortfolioAnalysisNotFoundError) {
    sendApiError(request, response, 404, "ANALYSIS_NOT_FOUND", "Completed portfolio analysis was not found.");
    return true;
  }
  if (error instanceof PortfolioReportNotFoundError) {
    sendApiError(request, response, 404, "REPORT_NOT_FOUND", "Portfolio report was not found.");
    return true;
  }
  if (error instanceof UnsupportedPortfolioCurrencyError) {
    sendApiError(request, response, 422, "UNSUPPORTED_PORTFOLIO_CURRENCY", "Portfolio assets must use the base currency.");
    return true;
  }
  if (error instanceof UnsupportedBenchmarkRateCurrencyError) {
    sendApiError(request, response, 422, "UNSUPPORTED_BENCHMARK_CURRENCY", "No benchmark-rate source is configured for the portfolio base currency.");
    return true;
  }
  if (error instanceof MissingBenchmarkRateDataError) {
    sendApiError(request, response, 422, "MISSING_BENCHMARK_RATE_DATA", "Benchmark-rate history is missing for the requested analysis period.");
    return true;
  }
  if (error instanceof StaleBenchmarkRateDataError) {
    sendApiError(request, response, 422, "STALE_BENCHMARK_RATE_DATA", "Benchmark-rate history is stale for the requested analysis period.");
    return true;
  }
  if (error instanceof InvalidPortfolioAnalysisDataError) {
    sendApiError(request, response, 422, "INVALID_ANALYSIS_DATA", "Stored quote history cannot be analyzed.");
    return true;
  }
  return false;
}

function parsePortfolioInput(input: z.infer<typeof portfolioSchema>) {
  return {
    ...input,
    positions: input.positions.map((position) => ({
      ...position,
      acquiredAt: position.acquiredAt ? new Date(position.acquiredAt) : undefined
    }))
  };
}

function sendHtmlReport(
  response: Response,
  report: { reportId: string; html: string },
  statusCode: 200 | 201
): void {
  response
    .status(statusCode)
    .type("html")
    .setHeader("Content-Disposition", `attachment; filename="investment-portfolio-analysis-${report.reportId}.html"`)
    .setHeader("X-Report-Id", report.reportId)
    .setHeader("X-Content-Type-Options", "nosniff")
    .send(report.html);
}

function sendDocxReport(
  response: Response,
  report: { reportId: string; bytes: Uint8Array },
  statusCode: 200 | 201
): void {
  response
    .status(statusCode)
    .setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    .setHeader(
      "Content-Disposition",
      `attachment; filename="investment-portfolio-analysis-${report.reportId}.docx"`
    )
    .setHeader("X-Report-Id", report.reportId)
    .setHeader("X-Content-Type-Options", "nosniff")
    .send(Buffer.from(report.bytes));
}

function sendPdfReport(
  response: Response,
  report: { reportId: string; bytes: Uint8Array },
  statusCode: 200 | 201
): void {
  response
    .status(statusCode)
    .setHeader("Content-Type", "application/pdf")
    .setHeader(
      "Content-Disposition",
      `attachment; filename="investment-portfolio-analysis-${report.reportId}.pdf"`
    )
    .setHeader("X-Report-Id", report.reportId)
    .setHeader("X-Content-Type-Options", "nosniff")
    .send(Buffer.from(report.bytes));
}

export function createPortfolioRouter(
  authService: AuthService,
  portfolioService: PortfolioService,
  portfolioAnalysisService: PortfolioAnalysisService,
  portfolioReportService: PortfolioReportService,
  auditService: AuditService,
  idempotencyStore: IdempotencyStore
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    response.status(200).json({ items: await portfolioService.listOwnedBy(userId) });
  });

  router.get("/:id/analyses", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const query = analysisListQuerySchema.safeParse(request.query);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !query.success) {
      sendApiError(request, response, 400, "INVALID_ANALYSIS_HISTORY_REQUEST", "Invalid analysis history request.");
      return;
    }

    try {
      const items = await portfolioAnalysisService.listOwnedAnalyses(
        userId,
        portfolioId.data,
        query.data.limit,
        query.data.cursor
      );
      response.status(200).json(items);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/:id/analyses/:analysisId/reports/html", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.generateHtml(
        userId,
        portfolioId.data,
        analysisId.data
      );
      await recordRequestAudit(auditService, request, {
        action: "ANALYSIS_REPORT_GENERATED",
        entityType: "Report",
        entityId: report.reportId,
        details: { format: "HTML", analysisId: analysisId.data }
      });
      sendHtmlReport(response, report, 201);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/:id/analyses/:analysisId/reports/docx", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.generateDocx(
        userId,
        portfolioId.data,
        analysisId.data
      );
      await recordRequestAudit(auditService, request, {
        action: "ANALYSIS_REPORT_GENERATED",
        entityType: "Report",
        entityId: report.reportId,
        details: { format: "DOCX", analysisId: analysisId.data }
      });
      sendDocxReport(response, report, 201);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/analyses/:analysisId/reports/:reportId/docx", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    const reportId = portfolioIdSchema.safeParse(request.params.reportId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success || !reportId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.downloadDocx(
        userId,
        portfolioId.data,
        analysisId.data,
        reportId.data
      );
      sendDocxReport(response, report, 200);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/:id/analyses/:analysisId/reports/pdf", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.generatePdf(
        userId,
        portfolioId.data,
        analysisId.data
      );
      await recordRequestAudit(auditService, request, {
        action: "ANALYSIS_REPORT_GENERATED",
        entityType: "Report",
        entityId: report.reportId,
        details: { format: "PDF", analysisId: analysisId.data }
      });
      sendPdfReport(response, report, 201);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/analyses/:analysisId/reports/:reportId/pdf", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    const reportId = portfolioIdSchema.safeParse(request.params.reportId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success || !reportId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.downloadPdf(
        userId,
        portfolioId.data,
        analysisId.data,
        reportId.data
      );
      sendPdfReport(response, report, 200);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/analyses/:analysisId/reports/:reportId", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const analysisId = portfolioIdSchema.safeParse(request.params.analysisId);
    const reportId = portfolioIdSchema.safeParse(request.params.reportId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !analysisId.success || !reportId.success) {
      sendApiError(request, response, 400, "INVALID_REPORT_REQUEST", "Invalid report request.");
      return;
    }

    try {
      const report = await portfolioReportService.downloadHtml(
        userId,
        portfolioId.data,
        analysisId.data,
        reportId.data
      );
      sendHtmlReport(response, report, 200);
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const parsed = portfolioSchema.safeParse(request.body);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_INPUT", "Invalid portfolio details.");
      return;
    }

    try {
      const item = await portfolioService.create({
        ...parsePortfolioInput(parsed.data),
        userId
      });
      await recordRequestAudit(auditService, request, {
        action: "PORTFOLIO_CREATED",
        entityType: "Portfolio",
        entityId: item.id,
        details: { name: item.name }
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio ID.");
      return;
    }

    try {
      const item = await portfolioService.findOwnedBy(userId, portfolioId.data);
      response.status(200).json({ item });
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/:id/analysis", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const parsed = analysisSchema.safeParse(request.body);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !parsed.success) {
      sendApiError(request, response, 400, "INVALID_ANALYSIS_REQUEST", "Invalid portfolio analysis request.");
      return;
    }

    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        `POST /portfolios/${portfolioId.data}/analysis`,
        async () => {
          const item = await portfolioAnalysisService.analyze({
            ...parsed.data,
            userId,
            portfolioId: portfolioId.data
          });
          await recordRequestAudit(auditService, request, {
            action: "PORTFOLIO_ANALYSIS_COMPLETED",
            entityType: "Analysis",
            entityId: item.analysisId,
            details: {
              portfolioId: portfolioId.data,
              riskFreeRateMode: item.riskFreeRateMode
            }
          });
          return { status: 200, body: { item } };
        }
      );
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.put("/:id", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const parsed = portfolioSchema.safeParse(request.body);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !parsed.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_UPDATE", "Invalid portfolio update.");
      return;
    }

    try {
      const item = await portfolioService.updateOwnedBy(
        userId,
        portfolioId.data,
        parsePortfolioInput(parsed.data)
      );
      await recordRequestAudit(auditService, request, {
        action: "PORTFOLIO_UPDATED",
        entityType: "Portfolio",
        entityId: item.id,
        details: { name: item.name }
      });
      response.status(200).json({ item });
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  router.delete("/:id", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio ID.");
      return;
    }

    try {
      await portfolioService.softDeleteOwnedBy(userId, portfolioId.data);
      await recordRequestAudit(auditService, request, {
        action: "PORTFOLIO_DELETED",
        entityType: "Portfolio",
        entityId: portfolioId.data
      });
      response.status(204).end();
    } catch (error) {
      if (!respondWithPortfolioError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
