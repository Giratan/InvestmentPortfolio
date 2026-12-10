import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { PortfolioTradeService } from "../application/portfolio/PortfolioTradeService.js";
import type { TaxReportService } from "../application/portfolio/TaxReportService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { PortfolioNotFoundError } from "../application/portfolio/PortfolioErrors.js";
import { MissingExchangeRateError } from "../application/accounts/AccountErrors.js";
import {
  InsufficientInvestedAmountError,
  InsufficientPositionQuantityError,
  InvalidTradeRequestError,
  TradeAssetNotInPortfolioError
} from "../application/portfolio/PortfolioTradeErrors.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const portfolioIdSchema = z.string().trim().min(1).max(191);
const decimalSchema = z.string().regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/);

const tradeSchema = z.object({
  assetId: z.string().trim().min(1).max(191),
  side: z.enum(["BUY", "SELL"]),
  quantity: decimalSchema,
  price: decimalSchema,
  fee: decimalSchema.optional(),
  executedAt: z.iso.datetime({ offset: true }).optional()
}).strict();

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().trim().min(1).max(256).optional()
}).strict();

const reportQuerySchema = z.object({
  from: z.iso.date().optional(),
  through: z.iso.date().optional()
}).strict();

function respondWithTradeError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidTradeRequestError) {
    sendApiError(request, response, 400, "INVALID_TRADE", error.message);
    return true;
  }
  if (error instanceof PortfolioNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
    return true;
  }
  if (error instanceof TradeAssetNotInPortfolioError) {
    sendApiError(request, response, 422, "TRADE_ASSET_NOT_IN_PORTFOLIO", "The asset is not part of this portfolio's positions.");
    return true;
  }
  if (error instanceof InsufficientInvestedAmountError) {
    sendApiError(request, response, 422, "INSUFFICIENT_INVESTED_AMOUNT", "Insufficient invested amount in the portfolio.");
    return true;
  }
  if (error instanceof InsufficientPositionQuantityError) {
    sendApiError(request, response, 422, "INSUFFICIENT_POSITION_QUANTITY", "The position does not hold enough quantity to sell.");
    return true;
  }
  if (error instanceof MissingExchangeRateError) {
    sendApiError(request, response, 422, "MISSING_EXCHANGE_RATE", "No exchange rate is available for this currency pair.");
    return true;
  }
  return false;
}

export function createTradeRouter(
  authService: AuthService,
  tradeService: PortfolioTradeService,
  taxReportService: TaxReportService,
  auditService: AuditService,
  idempotencyStore: IdempotencyStore
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.post("/:id/trades", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const parsed = tradeSchema.safeParse(request.body);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !parsed.success) {
      sendApiError(request, response, 400, "INVALID_TRADE", "Invalid trade request.");
      return;
    }
    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        `POST /portfolios/${portfolioId.data}/trades`,
        async () => {
          const trade = await tradeService.execute(userId, portfolioId.data, parsed.data);
          await recordRequestAudit(auditService, request, {
            action: "PORTFOLIO_TRADE",
            entityType: "PortfolioTrade",
            entityId: trade.id,
            details: {
              portfolioId: portfolioId.data,
              side: trade.side,
              assetId: trade.assetId,
              quantity: trade.quantity,
              settledAmount: trade.settledAmount,
              portfolioCurrencyCode: trade.portfolioCurrencyCode
            }
          });
          return { status: 201, body: { trade } };
        }
      );
    } catch (error) {
      if (!respondWithTradeError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/trades/export", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_TRADE_QUERY", "Invalid trade query.");
      return;
    }
    try {
      const csv = await tradeService.exportCsv(userId, portfolioId.data);
      response
        .status(200)
        .setHeader("content-type", "text/csv; charset=utf-8")
        .setHeader("content-disposition", `attachment; filename=portfolio-${portfolioId.data}-trades.csv`)
        .send(csv);
    } catch (error) {
      if (!respondWithTradeError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/tax-report", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const query = reportQuerySchema.safeParse(request.query);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !query.success) {
      sendApiError(request, response, 400, "INVALID_TAX_REPORT", "Invalid tax report query.");
      return;
    }
    try {
      response.status(200).json(
        await taxReportService.report(userId, portfolioId.data, query.data)
      );
    } catch (error) {
      if (!respondWithTradeError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/tax-report/export", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const query = reportQuerySchema.safeParse(request.query);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !query.success) {
      sendApiError(request, response, 400, "INVALID_TAX_REPORT", "Invalid tax report query.");
      return;
    }
    try {
      const csv = await taxReportService.exportCsv(userId, portfolioId.data, query.data);
      response
        .status(200)
        .setHeader("content-type", "text/csv; charset=utf-8")
        .setHeader("content-disposition", `attachment; filename=portfolio-${portfolioId.data}-tax-report.csv`)
        .send(csv);
    } catch (error) {
      if (!respondWithTradeError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/:id/trades", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    const query = listQuerySchema.safeParse(request.query);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success || !query.success) {
      sendApiError(request, response, 400, "INVALID_TRADE_QUERY", "Invalid trade query.");
      return;
    }
    try {
      response.status(200).json(
        await tradeService.list(userId, portfolioId.data, query.data)
      );
    } catch (error) {
      if (!respondWithTradeError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
