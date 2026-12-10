import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import {
  InvalidHistoricalQuoteError,
  QuoteAssetNotFoundError
} from "../application/quotes/QuoteErrors.js";
import type { QuoteService } from "../application/quotes/QuoteService.js";
import type { QuoteCoverageService } from "../application/quotes/QuoteCoverageService.js";
import type { ProviderQuoteFetchService } from "../application/marketData/ProviderQuoteFetchService.js";
import { InvalidMarketDataProviderError } from "../application/marketData/MarketDataErrors.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const assetIdSchema = z.string().trim().min(1).max(191);
const quoteSchema = z.object({
  tradeDate: z.iso.date(),
  openPrice: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  closePrice: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  highPrice: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  lowPrice: z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/),
  volume: z.string().regex(/^(?:0|[1-9]\d{0,27})(?:\.\d{1,8})?$/)
}).strict();
const quoteImportSchema = z.object({
  quotes: z.array(quoteSchema).min(1).max(500)
}).strict();
const quoteRangeSchema = z.object({
  from: z.iso.date(),
  through: z.iso.date()
}).strict();
const quoteFetchSchema = z.object({
  period: z.enum(["1Y", "3Y", "5Y", "MAX"]).optional(),
  from: z.iso.date().optional(),
  through: z.iso.date().optional()
}).strict().refine(
  (value) => value.from !== undefined || value.period !== undefined,
  { message: "Provide either period or from." }
);

function respondWithQuoteError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidHistoricalQuoteError) {
    sendApiError(request, response, 400, "INVALID_HISTORICAL_QUOTE", "Invalid historical quote data.");
    return true;
  }
  if (error instanceof QuoteAssetNotFoundError) {
    sendApiError(request, response, 404, "ASSET_NOT_FOUND", "Asset was not found.");
    return true;
  }
  if (error instanceof InvalidMarketDataProviderError) {
    sendApiError(request, response, 400, "INVALID_MARKET_DATA_PROVIDER", "No enabled provider with historical quote mapping is configured.");
    return true;
  }

  return false;
}

export function createQuoteRouter(
  authService: AuthService,
  quoteService: QuoteService,
  auditService: AuditService,
  idempotencyStore: IdempotencyStore,
  quoteCoverageService: QuoteCoverageService,
  providerQuoteFetchService: ProviderQuoteFetchService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));

  router.get("/assets/:assetId/quotes", async (request, response) => {
    const assetId = assetIdSchema.safeParse(request.params.assetId);
    const range = quoteRangeSchema.safeParse(request.query);
    if (!assetId.success || !range.success) {
      sendApiError(request, response, 400, "INVALID_QUOTE_RANGE", "Invalid historical quote range.");
      return;
    }

    try {
      const items = await quoteService.getHistoricalQuotesForAnalysis({
        assetId: assetId.data,
        ...range.data
      });
      response.status(200).json({ items });
    } catch (error) {
      if (!respondWithQuoteError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/assets/:assetId/quotes/coverage", async (request, response) => {
    const assetId = assetIdSchema.safeParse(request.params.assetId);
    const range = quoteRangeSchema.safeParse(request.query);
    if (!assetId.success || !range.success) {
      sendApiError(request, response, 400, "INVALID_QUOTE_RANGE", "Invalid quote coverage range.");
      return;
    }

    const userId = request.session.userId;
    if (!userId) {
      sendApiError(request, response, 401, "UNAUTHENTICATED", "Authentication required.");
      return;
    }

    try {
      const coverage = await quoteCoverageService.getCoverage({
        assetId: assetId.data,
        userId,
        ...range.data
      });
      response.status(200).json({ item: coverage });
    } catch (error) {
      if (!respondWithQuoteError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/assets/:assetId/quotes/fetch", async (request, response) => {
    const assetId = assetIdSchema.safeParse(request.params.assetId);
    const body = quoteFetchSchema.safeParse(request.body ?? {});
    if (!assetId.success || !body.success) {
      sendApiError(request, response, 400, "INVALID_QUOTE_FETCH", "Invalid quote fetch request.");
      return;
    }

    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        `POST /market-data/assets/${assetId.data}/quotes/fetch`,
        async () => {
          const result = await providerQuoteFetchService.fetchForAsset({
            assetId: assetId.data,
            ...body.data
          });
          await recordRequestAudit(auditService, request, {
            action: "PROVIDER_QUOTES_FETCH",
            entityType: "Asset",
            entityId: assetId.data,
            details: {
              from: result.from,
              through: result.through,
              totalImported: result.totalImported,
              sources: result.sources.map((source) => ({
                code: source.code,
                status: source.status,
                importedCount: source.importedCount
              }))
            }
          });
          return { status: 200, body: { item: result } };
        }
      );
    } catch (error) {
      if (!respondWithQuoteError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post(
    "/assets/:assetId/quotes/import",
    requireRole("ADMIN"),
    async (request, response) => {
      const assetId = assetIdSchema.safeParse(request.params.assetId);
      const body = quoteImportSchema.safeParse(request.body);
      if (!assetId.success || !body.success) {
        sendApiError(request, response, 400, "INVALID_QUOTE_IMPORT", "Invalid historical quote import.");
        return;
      }

      try {
        await respondIdempotent(
          idempotencyStore,
          request,
          response,
          `POST /market-data/assets/${assetId.data}/quotes/import`,
          async () => {
            const items = await quoteService.importQuotes(assetId.data, body.data.quotes);
            await recordRequestAudit(auditService, request, {
              action: "QUOTE_IMPORT",
              entityType: "Asset",
              entityId: assetId.data,
              details: { importedCount: items.length }
            });
            return { status: 200, body: { items } };
          }
        );
      } catch (error) {
        if (!respondWithQuoteError(error, request, response)) {
          throw error;
        }
      }
    }
  );

  return router;
}
