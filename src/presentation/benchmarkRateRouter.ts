import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  BenchmarkRateSourceUnavailableError,
  InvalidBenchmarkRateRequestError,
  InvalidBenchmarkRateSourceResponseError,
  NoBenchmarkRateDataError,
  UnsupportedBenchmarkRateCurrencyError
} from "../application/benchmarkRates/BenchmarkRateErrors.js";
import type { BenchmarkRateService } from "../application/benchmarkRates/BenchmarkRateService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import { recordRequestAudit } from "./audit.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const currencyCodeSchema = z.string().regex(/^(RUB|USD|EUR)$/);
const rangeSchema = z.object({
  from: z.iso.date(),
  through: z.iso.date()
}).strict();

function respondWithBenchmarkRateError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidBenchmarkRateRequestError) {
    sendApiError(request, response, 400, "INVALID_BENCHMARK_RATE_REQUEST", "Invalid benchmark-rate request.");
    return true;
  }
  if (error instanceof UnsupportedBenchmarkRateCurrencyError) {
    sendApiError(request, response, 400, "UNSUPPORTED_BENCHMARK_RATE_CURRENCY", "No benchmark rate is configured for this currency.");
    return true;
  }
  if (error instanceof NoBenchmarkRateDataError) {
    sendApiError(request, response, 422, "NO_BENCHMARK_RATE_DATA", "No benchmark rates are available for this range.");
    return true;
  }
  if (error instanceof BenchmarkRateSourceUnavailableError) {
    sendApiError(request, response, 502, "BENCHMARK_RATE_SOURCE_UNAVAILABLE", "The official benchmark-rate source is unavailable.");
    return true;
  }
  if (error instanceof InvalidBenchmarkRateSourceResponseError) {
    sendApiError(request, response, 502, "BENCHMARK_RATE_SOURCE_INVALID", "The official benchmark-rate source returned invalid data.");
    return true;
  }
  return false;
}

export function createBenchmarkRateRouter(
  authService: AuthService,
  benchmarkRateService: BenchmarkRateService,
  auditService: AuditService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService), requireRole("ADMIN"));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/:currencyCode", async (request, response) => {
    const currencyCode = currencyCodeSchema.safeParse(request.params.currencyCode);
    const range = rangeSchema.safeParse(request.query);
    if (!currencyCode.success || !range.success) {
      sendApiError(request, response, 400, "INVALID_BENCHMARK_RATE_QUERY", "Invalid benchmark-rate query.");
      return;
    }

    try {
      response.status(200).json(
        await benchmarkRateService.list(currencyCode.data, range.data)
      );
    } catch (error) {
      if (!respondWithBenchmarkRateError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/:currencyCode/sync", async (request, response) => {
    const currencyCode = currencyCodeSchema.safeParse(request.params.currencyCode);
    const range = rangeSchema.safeParse(request.body);
    if (!currencyCode.success || !range.success) {
      sendApiError(request, response, 400, "INVALID_BENCHMARK_RATE_SYNC_REQUEST", "Invalid benchmark-rate synchronization request.");
      return;
    }

    try {
      const result = await benchmarkRateService.sync(currencyCode.data, range.data);
      await recordRequestAudit(auditService, request, {
        action: "BENCHMARK_RATE_SYNC",
        entityType: "Currency",
        entityId: currencyCode.data,
        details: { from: range.data.from, through: range.data.through }
      });
      response.status(200).json(result);
    } catch (error) {
      if (!respondWithBenchmarkRateError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
