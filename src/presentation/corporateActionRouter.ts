import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { CorporateActionService } from "../application/corporateActions/CorporateActionService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import {
  CorporateActionAssetNotFoundError,
  CorporateActionNotFoundError,
  InvalidCorporateActionError
} from "../application/corporateActions/CorporateActionErrors.js";
import { PortfolioNotFoundError } from "../application/portfolio/PortfolioErrors.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const decimalSchema = z.string().regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/);
const dateSchema = z.iso.date();
const idSchema = z.string().trim().min(1).max(191);

const actionSchema = z.object({
  assetId: idSchema,
  type: z.enum(["DIVIDEND", "SPLIT"]),
  amountPerShare: decimalSchema.optional(),
  splitRatio: decimalSchema.optional(),
  exDate: dateSchema,
  payDate: dateSchema.optional()
}).strict();

const listQuerySchema = z.object({
  assetId: idSchema.optional(),
  type: z.enum(["DIVIDEND", "SPLIT"]).optional(),
  from: dateSchema.optional(),
  through: dateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional()
}).strict();

function respondWithCorporateActionError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidCorporateActionError) {
    sendApiError(request, response, 400, "INVALID_CORPORATE_ACTION", error.message);
    return true;
  }
  if (error instanceof CorporateActionNotFoundError) {
    sendApiError(request, response, 404, "CORPORATE_ACTION_NOT_FOUND", "Corporate action was not found.");
    return true;
  }
  if (error instanceof CorporateActionAssetNotFoundError) {
    sendApiError(request, response, 404, "ASSET_NOT_FOUND", "Asset was not found.");
    return true;
  }
  if (error instanceof PortfolioNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
    return true;
  }
  return false;
}

export function createCorporateActionRouter(
  authService: AuthService,
  actionService: CorporateActionService,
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
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      sendApiError(request, response, 400, "INVALID_CORPORATE_ACTION_QUERY", "Invalid corporate action query.");
      return;
    }
    try {
      response.status(200).json(await actionService.list(query.data));
    } catch (error) {
      if (!respondWithCorporateActionError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/", requireRole("ADMIN"), async (request, response) => {
    const parsed = actionSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_CORPORATE_ACTION", "Invalid corporate action request.");
      return;
    }
    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        "POST /corporate-actions",
        async () => {
          const action = await actionService.create(parsed.data);
          await recordRequestAudit(auditService, request, {
            action: "CORPORATE_ACTION_CREATE",
            entityType: "CorporateAction",
            entityId: action.id,
            details: { assetId: action.assetId, type: action.type, exDate: action.exDate }
          });
          return { status: 201, body: { action } };
        }
      );
    } catch (error) {
      if (!respondWithCorporateActionError(error, request, response)) {
        throw error;
      }
    }
  });

  router.delete("/:id", requireRole("ADMIN"), async (request, response) => {
    const id = idSchema.safeParse(request.params.id);
    if (!id.success) {
      sendApiError(request, response, 400, "INVALID_CORPORATE_ACTION_ID", "Invalid corporate action identifier.");
      return;
    }
    try {
      await actionService.remove(id.data);
      await recordRequestAudit(auditService, request, {
        action: "CORPORATE_ACTION_DELETE",
        entityType: "CorporateAction",
        entityId: id.data
      });
      response.status(204).end();
    } catch (error) {
      if (!respondWithCorporateActionError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/portfolios/:portfolioId/dividends", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = idSchema.safeParse(request.params.portfolioId);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio identifier.");
      return;
    }
    try {
      response.status(200).json(await actionService.portfolioDividends(userId, portfolioId.data));
    } catch (error) {
      if (!respondWithCorporateActionError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
