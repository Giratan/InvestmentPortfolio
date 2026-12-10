import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import {
  InvalidPrivateQuoteCsvError,
  QuoteAssetNotFoundError
} from "../application/quotes/QuoteErrors.js";
import type { PrivateQuoteCsvService } from "../application/quotes/PrivateQuoteCsvService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const assetIdSchema = z.string().trim().min(1).max(191);

function respondWithPrivateQuoteError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidPrivateQuoteCsvError) {
    sendApiError(
      request,
      response,
      400,
      "INVALID_PRIVATE_QUOTE_CSV",
      "Private quote CSV is invalid.",
      { issues: error.issues }
    );
    return true;
  }
  if (error instanceof QuoteAssetNotFoundError) {
    sendApiError(request, response, 404, "ASSET_NOT_FOUND", "Asset was not found.");
    return true;
  }
  return false;
}

export function createPrivateQuoteRouter(
  authService: AuthService,
  quoteCsvService: PrivateQuoteCsvService,
  auditService: AuditService,
  idempotencyStore: IdempotencyStore
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.post(
    "/:assetId/private-quotes/preview",
    express.text({ type: "text/csv", limit: "1mb" }),
    (request, response) => {
      const assetId = assetIdSchema.safeParse(request.params.assetId);
      const csvText = typeof request.body === "string" && request.body.length > 0
        ? request.body
        : null;
      if (!assetId.success || csvText === null) {
        sendApiError(request, response, 400, "INVALID_PRIVATE_QUOTE_PREVIEW", "Invalid private quote CSV preview request.");
        return;
      }
      response.status(200).json(quoteCsvService.preview(csvText));
    }
  );

  router.post(
    "/:assetId/private-quotes/import",
    express.text({ type: "text/csv", limit: "1mb" }),
    async (request, response) => {
      const userId = request.authenticatedUser?.id;
      const assetId = assetIdSchema.safeParse(request.params.assetId);
      const csvText = typeof request.body === "string" && request.body.length > 0
        ? request.body
        : null;
      if (!userId) {
        sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
        return;
      }
      if (!assetId.success || csvText === null) {
        sendApiError(request, response, 400, "INVALID_PRIVATE_QUOTE_IMPORT", "Invalid private quote CSV import request.");
        return;
      }

      try {
        await respondIdempotent(
          idempotencyStore,
          request,
          response,
          `POST /assets/${assetId.data}/private-quotes/import`,
          async () => {
            const items = await quoteCsvService.importForUser(
              userId,
              assetId.data,
              csvText
            );
            await recordRequestAudit(auditService, request, {
              action: "PRIVATE_QUOTE_IMPORT",
              entityType: "Asset",
              entityId: assetId.data,
              details: { importedCount: items.length }
            });
            return { status: 200, body: { items } };
          }
        );
      } catch (error) {
        if (!respondWithPrivateQuoteError(error, request, response)) {
          throw error;
        }
      }
    }
  );

  return router;
}
