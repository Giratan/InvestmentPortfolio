import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { NotificationService } from "../application/notifications/NotificationService.js";
import { NotificationNotFoundError } from "../application/notifications/NotificationErrors.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const idSchema = z.string().trim().min(1).max(191);
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  unreadOnly: z.enum(["true", "false"]).optional()
}).strict();

function userId(request: Request, response: Response): string | null {
  const id = request.authenticatedUser?.id;
  if (!id) {
    sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
    return null;
  }
  return id;
}

export function createNotificationRouter(
  authService: AuthService,
  notificationService: NotificationService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      sendApiError(request, response, 400, "INVALID_NOTIFICATION_QUERY", "Invalid notification query.");
      return;
    }
    response.status(200).json(
      await notificationService.list(id, {
        limit: query.data.limit,
        unreadOnly: query.data.unreadOnly === "true"
      })
    );
  });

  router.post("/generate", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    const generated = await notificationService.generateLazy(id);
    response.status(200).json({ generated });
  });

  router.post("/read-all", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    response.status(200).json(await notificationService.markAllRead(id));
  });

  router.post("/:id/read", async (request, response) => {
    const id = userId(request, response);
    const notificationId = idSchema.safeParse(request.params.id);
    if (!id) return;
    if (!notificationId.success) {
      sendApiError(request, response, 400, "INVALID_NOTIFICATION_ID", "Invalid notification identifier.");
      return;
    }
    try {
      response.status(200).json({ notification: await notificationService.markRead(id, notificationId.data) });
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        sendApiError(request, response, 404, "NOTIFICATION_NOT_FOUND", "Notification was not found.");
        return;
      }
      throw error;
    }
  });

  return router;
}
