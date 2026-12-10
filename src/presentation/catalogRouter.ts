import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import {
  CatalogCursorNotFoundError,
  CatalogReferenceNotFoundError,
  DuplicateCatalogEntryError
} from "../application/catalog/CatalogErrors.js";
import type { CatalogService } from "../application/catalog/CatalogService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import { recordRequestAudit } from "./audit.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const currencySchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z]{3}$/),
  name: z.string().trim().min(1).max(191)
}).strict();

const sectorSchema = z.object({
  name: z.string().trim().min(1).max(191)
}).strict();

const assetSchema = z.object({
  ticker: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/),
  name: z.string().trim().min(1).max(191),
  externalCode: z.string().trim().max(64).optional(),
  assetType: z.enum(["STOCK", "BOND", "ETF", "FUND", "OTHER"]),
  currencyId: z.string().min(1).max(191),
  sectorId: z.string().min(1).max(191).optional()
}).strict();

const listAssetsSchema = z.object({
  search: z.string().trim().min(1).max(64).optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(191).optional()
}).strict();

const assetIdSchema = z.string().min(1).max(191);

function respondWithCatalogError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof DuplicateCatalogEntryError) {
    sendApiError(request, response, 409, "CATALOG_DUPLICATE_ENTRY", "A catalog entry with that unique key already exists.");
    return true;
  }
  if (error instanceof CatalogReferenceNotFoundError) {
    sendApiError(request, response, 404, "CATALOG_REFERENCE_NOT_FOUND", "A referenced catalog entry was not found.");
    return true;
  }

  return false;
}

export function createCatalogRouter(
  authService: AuthService,
  catalogService: CatalogService,
  auditService: AuditService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));

  router.get("/asset-types", async (_request, response) => {
    response.status(200).json({ items: await catalogService.listAssetTypes() });
  });

  router.get("/currencies", async (_request, response) => {
    response.status(200).json({ items: await catalogService.listCurrencies() });
  });

  router.post("/currencies", requireRole("ADMIN"), async (request, response) => {
    const parsed = currencySchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_CURRENCY_DETAILS", "Invalid currency details.");
      return;
    }

    try {
      const item = await catalogService.createCurrency(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "CATALOG_CURRENCY_CREATED",
        entityType: "Currency",
        entityId: item.id
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithCatalogError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/sectors", async (_request, response) => {
    response.status(200).json({ items: await catalogService.listSectors() });
  });

  router.post("/sectors", requireRole("ADMIN"), async (request, response) => {
    const parsed = sectorSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_SECTOR_DETAILS", "Invalid sector details.");
      return;
    }

    try {
      const item = await catalogService.createSector(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "CATALOG_SECTOR_CREATED",
        entityType: "Sector",
        entityId: item.id
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithCatalogError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/assets", async (request, response) => {
    const parsed = listAssetsSchema.safeParse(request.query);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_ASSET_SEARCH", "Invalid asset search parameters.");
      return;
    }
    if (parsed.data.includeInactive === "true" && request.authenticatedUser?.role !== "ADMIN") {
      sendApiError(request, response, 403, "INSUFFICIENT_PERMISSIONS", "Insufficient permissions.");
      return;
    }

    let items;
    try {
      items = await catalogService.listAssets({
        search: parsed.data.search,
        includeInactive: parsed.data.includeInactive === "true",
        limit: parsed.data.limit,
        cursor: parsed.data.cursor
      });
    } catch (error) {
      if (error instanceof CatalogCursorNotFoundError) {
        sendApiError(request, response, 400, "ASSET_CURSOR_NOT_FOUND", "Asset pagination cursor was not found.");
        return;
      }

      throw error;
    }
    response.status(200).json({
      items,
      nextCursor: items.length === parsed.data.limit ? items.at(-1)?.id ?? null : null
    });
  });

  router.post("/assets", requireRole("ADMIN"), async (request, response) => {
    const parsed = assetSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_ASSET_DETAILS", "Invalid asset details.");
      return;
    }

    try {
      const item = await catalogService.createAsset(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "CATALOG_ASSET_CREATED",
        entityType: "Asset",
        entityId: item.id
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithCatalogError(error, request, response)) {
        throw error;
      }
    }
  });

  router.patch("/assets/:id/active", requireRole("ADMIN"), async (request, response) => {
    const assetId = assetIdSchema.safeParse(request.params.id);
    const body = z.object({ isActive: z.boolean() }).strict().safeParse(request.body);
    if (!assetId.success || !body.success) {
      sendApiError(request, response, 400, "INVALID_ASSET_STATUS_REQUEST", "Invalid asset status request.");
      return;
    }

    try {
      const item = await catalogService.setAssetActive(assetId.data, body.data.isActive);
      await recordRequestAudit(auditService, request, {
        action: "CATALOG_ASSET_STATUS_CHANGED",
        entityType: "Asset",
        entityId: item.id,
        details: { isActive: body.data.isActive }
      });
      response.status(200).json({ item });
    } catch (error) {
      if (!respondWithCatalogError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
