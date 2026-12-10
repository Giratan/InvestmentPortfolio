import { Router } from "express";
import { z } from "zod";
import type { AuditService } from "../application/audit/AuditService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

export const auditListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(512).optional(),
  userId: z.string().trim().min(1).max(191).optional(),
  action: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,63}$/).optional(),
  entityType: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]{1,31}$/).optional(),
  from: z.iso.date().optional(),
  through: z.iso.date().optional()
}).strict();

export function createAuditRouter(
  authService: AuthService,
  auditService: AuditService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService), requireRole("ADMIN"));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const parsed = auditListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_AUDIT_QUERY", "Invalid audit event query.");
      return;
    }
    response.status(200).json(await auditService.list(parsed.data));
  });

  return router;
}
