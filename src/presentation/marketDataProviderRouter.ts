import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import {
  DuplicateMarketDataProviderError,
  InvalidMarketDataProviderError,
  MarketDataProviderNotFoundError
} from "../application/marketData/MarketDataErrors.js";
import type { MarketDataProviderService } from "../application/marketData/MarketDataProviderService.js";
import type { HistoricalQuoteImportService } from "../application/marketData/HistoricalQuoteImportService.js";
import { MarketDataFetchError } from "../application/marketData/MarketDataFetchError.js";
import { QuoteAssetNotFoundError } from "../application/quotes/QuoteErrors.js";
import { InvalidHistoricalQuoteError } from "../application/quotes/QuoteErrors.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const authTypeSchema = z.enum([
  "NONE",
  "BEARER_TOKEN_ENV",
  "API_KEY_HEADER_ENV",
  "API_KEY_QUERY_ENV"
]);
const credentialEnvKeySchema = z.string().regex(/^[A-Z_][A-Z0-9_]{0,190}$/);
const credentialHeaderNameSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
const pathSegmentSchema = z.union([
  z.string().min(1).max(128),
  z.number().int().min(0).max(100_000)
]);
const pathSchema = z.array(pathSegmentSchema).max(16);
const historicalQuoteMappingSchema = z.object({
  tradeDatePath: pathSchema.min(1),
  openPricePath: pathSchema.min(1),
  closePricePath: pathSchema.min(1),
  highPricePath: pathSchema.min(1),
  lowPricePath: pathSchema.min(1),
  volumePath: pathSchema.min(1)
}).strict();
const mappingProfileSchema = z.object({
  version: z.literal(1),
  recordPath: pathSchema,
  observedAtPath: pathSchema.min(1),
  lastPricePath: pathSchema.min(1),
  bidPricePath: pathSchema.min(1).optional(),
  askPricePath: pathSchema.min(1).optional(),
  historicalQuoteMapping: historicalQuoteMappingSchema.optional()
}).strict();

const createProviderSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{1,63}$/),
  name: z.string().trim().min(1).max(191),
  endpointTemplate: z.string().trim().min(1).max(2048),
  authType: authTypeSchema.default("NONE"),
  credentialEnvKey: credentialEnvKeySchema.optional(),
  credentialHeaderName: credentialHeaderNameSchema.optional(),
  priority: z.number().int().min(1).max(10_000).default(100),
  pollIntervalSeconds: z.number().int().min(10).max(86_400).default(60)
}).strict();

const updateProviderSchema = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  endpointTemplate: z.string().trim().min(1).max(2048).optional(),
  authType: authTypeSchema.optional(),
  credentialEnvKey: credentialEnvKeySchema.nullable().optional(),
  credentialHeaderName: credentialHeaderNameSchema.nullable().optional(),
  priority: z.number().int().min(1).max(10_000).optional(),
  pollIntervalSeconds: z.number().int().min(10).max(86_400).optional(),
  mappingProfile: mappingProfileSchema.nullable().optional(),
  isEnabled: z.boolean().optional()
}).strict().refine((value) => Object.keys(value).length > 0);

const suggestMappingSchema = z.object({
  sample: z.json()
}).strict();
const historicalImportSchema = z.object({
  assetId: z.string().trim().min(1).max(191),
  from: z.iso.date(),
  through: z.iso.date()
}).strict();
const providerIdSchema = z.string().trim().min(1).max(191);

function respondWithProviderError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof DuplicateMarketDataProviderError) {
    sendApiError(request, response, 409, "MARKET_DATA_PROVIDER_DUPLICATE", "A provider with that code already exists.");
    return true;
  }
  if (error instanceof MarketDataProviderNotFoundError) {
    sendApiError(request, response, 404, "MARKET_DATA_PROVIDER_NOT_FOUND", "Market data provider was not found.");
    return true;
  }
  if (error instanceof InvalidMarketDataProviderError) {
    sendApiError(request, response, 400, "INVALID_MARKET_DATA_PROVIDER", "Invalid market data provider configuration.");
    return true;
  }
  if (error instanceof MarketDataFetchError) {
    sendApiError(request, response, 502, "MARKET_DATA_FETCH_FAILED", "Market data provider request failed.", {
      reason: error.code
    });
    return true;
  }
  if (error instanceof InvalidHistoricalQuoteError) {
    sendApiError(request, response, 400, "INVALID_HISTORICAL_QUOTE", "Invalid historical quote data.");
    return true;
  }
  if (error instanceof QuoteAssetNotFoundError) {
    sendApiError(request, response, 404, "ASSET_NOT_FOUND", "Asset was not found.");
    return true;
  }

  return false;
}

export function createMarketDataProviderRouter(
  authService: AuthService,
  providerService: MarketDataProviderService,
  auditService: AuditService,
  historicalQuoteImportService: HistoricalQuoteImportService,
  idempotencyStore: IdempotencyStore
): Router {
  const router = Router();
  router.use("/sources", requireAuthenticated(authService), requireRole("ADMIN"));

  router.get("/sources", async (_request, response) => {
    response.status(200).json({ items: await providerService.listProviders() });
  });

  router.post("/sources", async (request, response) => {
    const parsed = createProviderSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_PROVIDER_DETAILS", "Invalid provider details.");
      return;
    }

    try {
      const item = await providerService.createProvider(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "MARKET_DATA_SOURCE_CREATED",
        entityType: "MarketDataSource",
        entityId: item.id,
        details: { code: item.code }
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithProviderError(error, request, response)) {
        throw error;
      }
    }
  });

  router.patch("/sources/:id", async (request, response) => {
    const id = providerIdSchema.safeParse(request.params.id);
    const body = updateProviderSchema.safeParse(request.body);
    if (!id.success || !body.success) {
      sendApiError(request, response, 400, "INVALID_PROVIDER_UPDATE", "Invalid provider update.");
      return;
    }

    try {
      const item = await providerService.updateProvider(id.data, body.data);
      await recordRequestAudit(auditService, request, {
        action: "MARKET_DATA_SOURCE_UPDATED",
        entityType: "MarketDataSource",
        entityId: item.id,
        details: { changedFields: Object.keys(body.data) }
      });
      response.status(200).json({ item });
    } catch (error) {
      if (!respondWithProviderError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/sources/:id/mapping-suggestions", async (request, response) => {
    const id = providerIdSchema.safeParse(request.params.id);
    const body = suggestMappingSchema.safeParse(request.body);
    if (!id.success || !body.success) {
      sendApiError(request, response, 400, "INVALID_MAPPING_SAMPLE", "Invalid mapping sample.");
      return;
    }

    try {
      const suggestion = await providerService.suggestRealtimeMapping(id.data, body.data.sample);
      response.status(200).json({ suggestion });
    } catch (error) {
      if (!respondWithProviderError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/sources/:id/historical-quotes/import", async (request, response) => {
    const id = providerIdSchema.safeParse(request.params.id);
    const body = historicalImportSchema.safeParse(request.body);
    if (!id.success || !body.success) {
      sendApiError(request, response, 400, "INVALID_HISTORICAL_IMPORT", "Invalid historical quote import request.");
      return;
    }

    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        `POST /market-data/sources/${id.data}/historical-quotes/import`,
        async () => {
          const result = await historicalQuoteImportService.importHistoricalQuotes(
            id.data,
            body.data
          );
          await recordRequestAudit(auditService, request, {
            action: "MARKET_DATA_HISTORICAL_QUOTES_IMPORTED",
            entityType: "MarketDataSource",
            entityId: id.data,
            details: {
              assetId: result.assetId,
              importedCount: result.importedCount,
              from: result.from,
              through: result.through
            }
          });
          return { status: 200, body: { item: result } };
        }
      );
    } catch (error) {
      if (!respondWithProviderError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
