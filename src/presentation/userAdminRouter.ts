import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuditService } from "../application/audit/AuditService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import { EmailAlreadyRegisteredError } from "../application/auth/AuthErrors.js";
import type { UserAdminService } from "../application/users/UserAdminService.js";
import {
  SelfAccountModificationError,
  UserNotFoundError
} from "../application/users/UserAdminErrors.js";
import { recordRequestAudit } from "./audit.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated, requireRole } from "./authentication.js";

const createUserSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(100),
  role: z.enum(["INVESTOR", "ADMIN"])
}).strict();

const updateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  role: z.enum(["INVESTOR", "ADMIN"]).optional(),
  isActive: z.boolean().optional()
}).strict().refine(
  (value) => value.displayName !== undefined ||
    value.role !== undefined ||
    value.isActive !== undefined,
  { message: "At least one field must be provided." }
);

const listUsersSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(254).optional(),
  search: z.string().trim().min(1).max(191).optional(),
  role: z.enum(["INVESTOR", "ADMIN"]).optional(),
  isActive: z.enum(["true", "false"]).optional()
}).strict();

const userIdSchema = z.string().trim().min(1).max(191);

function respondWithUserAdminError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof EmailAlreadyRegisteredError) {
    sendApiError(request, response, 409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists.");
    return true;
  }
  if (error instanceof UserNotFoundError) {
    sendApiError(request, response, 404, "USER_NOT_FOUND", "User was not found.");
    return true;
  }
  if (error instanceof SelfAccountModificationError) {
    sendApiError(request, response, 400, "SELF_ACCOUNT_MODIFICATION", error.message);
    return true;
  }
  return false;
}

export function createUserAdminRouter(
  authService: AuthService,
  userAdminService: UserAdminService,
  auditService: AuditService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService), requireRole("ADMIN"));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const parsed = listUsersSchema.safeParse(request.query);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_USER_SEARCH", "Invalid user search parameters.");
      return;
    }
    const { isActive, ...rest } = parsed.data;
    response.status(200).json(await userAdminService.list({
      ...rest,
      isActive: isActive === undefined ? undefined : isActive === "true"
    }));
  });

  router.post("/", async (request, response) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_USER_DETAILS", "Invalid user details.");
      return;
    }

    try {
      const item = await userAdminService.create(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "USER_CREATED",
        entityType: "User",
        entityId: item.id,
        details: { email: item.email, role: item.role }
      });
      response.status(201).json({ item });
    } catch (error) {
      if (!respondWithUserAdminError(error, request, response)) {
        throw error;
      }
    }
  });

  router.patch("/:id", async (request, response) => {
    const userId = userIdSchema.safeParse(request.params.id);
    const parsed = updateUserSchema.safeParse(request.body);
    const actorId = request.authenticatedUser?.id;
    if (!actorId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!userId.success || !parsed.success) {
      sendApiError(request, response, 400, "INVALID_USER_UPDATE", "Invalid user update.");
      return;
    }

    try {
      const item = await userAdminService.update(
        actorId,
        userId.data,
        parsed.data
      );
      await recordRequestAudit(auditService, request, {
        action: "USER_UPDATED",
        entityType: "User",
        entityId: item.id,
        details: { changedFields: Object.keys(parsed.data) }
      });
      response.status(200).json({ item });
    } catch (error) {
      if (!respondWithUserAdminError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
