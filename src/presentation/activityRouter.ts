import { Router } from "express";
import type { AuditService } from "../application/audit/AuditService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import type { UserActivityInsightsService } from "../application/activity/UserActivityInsightsService.js";
import { auditListQuerySchema } from "./auditRouter.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

export function createActivityRouter(
  authService: AuthService,
  auditService: AuditService,
  insightsService: UserActivityInsightsService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/insights", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    response.status(200).json(await insightsService.getInsights(userId));
  });

  router.get("/", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    const parsed = auditListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_ACTIVITY_QUERY", "Invalid activity query.");
      return;
    }
    const { userId: _ignoredUserId, ...filters } = parsed.data;
    response.status(200).json(await auditService.list({
      ...filters,
      subjectUserId: userId
    }));
  });

  return router;
}
