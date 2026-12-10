import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { CurrencyRateService } from "../application/currencyRates/CurrencyRateService.js";
import {
  CurrencyRateNotFoundError,
  CurrencyRateSourceUnavailableError,
  InvalidCurrencyRateRequestError
} from "../application/currencyRates/CurrencyRateErrors.js";
import { recordRequestAudit } from "./audit.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const currencyCodeSchema = z.string().trim().regex(/^[A-Za-z]{3}$/);
const rateSchema = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,8})?$/);
const dateSchema = z.iso.date();

const upsertSchema = z.object({
  baseCurrencyCode: currencyCodeSchema,
  quoteCurrencyCode: currencyCodeSchema,
  rate: rateSchema,
  rateDate: dateSchema.optional()
}).strict();

const listQuerySchema = z.object({
  baseCurrencyCode: currencyCodeSchema.optional(),
  quoteCurrencyCode: currencyCodeSchema.optional(),
  from: dateSchema.optional(),
  through: dateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional()
}).strict();

function respondWithCurrencyRateError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidCurrencyRateRequestError) {
    sendApiError(request, response, 400, "INVALID_CURRENCY_RATE_REQUEST", error.message);
    return true;
  }
  if (error instanceof CurrencyRateNotFoundError) {
    sendApiError(request, response, 404, "CURRENCY_RATE_NOT_FOUND", "No exchange rate was found for this currency pair.");
    return true;
  }
  if (error instanceof CurrencyRateSourceUnavailableError) {
    sendApiError(request, response, 502, "CURRENCY_RATE_SOURCE_UNAVAILABLE", "The official currency-rate source is unavailable.");
    return true;
  }
  return false;
}

export function createCurrencyRateRouter(
  authService: AuthService,
  currencyRateService: CurrencyRateService,
  auditService: AuditService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService), requireRole("ADMIN"));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      sendApiError(request, response, 400, "INVALID_CURRENCY_RATE_QUERY", "Invalid currency-rate query.");
      return;
    }
    try {
      response.status(200).json(await currencyRateService.list(query.data));
    } catch (error) {
      if (!respondWithCurrencyRateError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/", async (request, response) => {
    const parsed = upsertSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_CURRENCY_RATE", "Invalid currency-rate request.");
      return;
    }
    try {
      const rate = await currencyRateService.upsertManualRate(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "CURRENCY_RATE_UPSERT",
        entityType: "CurrencyRate",
        entityId: rate.id,
        details: {
          baseCurrencyCode: rate.baseCurrencyCode,
          quoteCurrencyCode: rate.quoteCurrencyCode,
          rate: rate.rate,
          rateDate: rate.rateDate,
          source: rate.source
        }
      });
      response.status(200).json({ rate });
    } catch (error) {
      if (!respondWithCurrencyRateError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/sync", async (request, response) => {
    try {
      const result = await currencyRateService.syncOfficialRates();
      await recordRequestAudit(auditService, request, {
        action: "CURRENCY_RATE_SYNC",
        entityType: "CurrencyRate",
        entityId: result.rateDate,
        details: { source: result.source, syncedCount: result.syncedCount }
      });
      response.status(200).json(result);
    } catch (error) {
      if (!respondWithCurrencyRateError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
