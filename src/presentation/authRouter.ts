import { randomBytes } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import { EmailAlreadyRegisteredError } from "../application/auth/AuthErrors.js";
import { sendApiError } from "./apiError.js";
import { recordRequestAudit } from "./audit.js";
import { requireAuthenticated } from "./authentication.js";

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(100)
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
}).strict();

const registrationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (request, response) => {
    sendApiError(request, response, 429, "RATE_LIMITED", "Too many registration attempts. Try again later.");
  }
});

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (request, response) => {
    sendApiError(request, response, 429, "RATE_LIMITED", "Too many login attempts. Try again later.");
  }
});

function regenerateSession(request: Express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function destroySession(request: Express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => error ? reject(error) : resolve());
  });
}

// express-session flushes response headers before the store write finishes;
// persist explicitly so the first post-login request cannot race the save.
function saveSession(request: Express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.save((error) => error ? reject(error) : resolve());
  });
}

export function createAuthRouter(
  authService: AuthService,
  auditService: AuditService,
  cookieName: string,
  secureCookies: boolean
): Router {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/csrf-token", (request, response) => {
    request.session.csrfToken ??= randomBytes(32).toString("base64url");
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ csrfToken: request.session.csrfToken });
  });

  router.post("/register", registrationRateLimit, async (request, response) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_REGISTRATION_DETAILS", "Invalid registration details.");
      return;
    }

    try {
      const user = await authService.register(parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "AUTH_REGISTER",
        entityType: "User",
        entityId: user.id,
        details: { email: user.email }
      });
      response.status(201).json({ user });
    } catch (error) {
      if (error instanceof EmailAlreadyRegisteredError) {
        sendApiError(request, response, 409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists.");
        return;
      }

      throw error;
    }
  });

  router.post("/login", loginRateLimit, async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_LOGIN_DETAILS", "Invalid login details.");
      return;
    }

    const user = await authService.authenticate(parsed.data.email, parsed.data.password);
    if (!user) {
      await recordRequestAudit(auditService, request, {
        action: "AUTH_LOGIN_FAILED",
        entityType: "User",
        details: { email: parsed.data.email.trim().toLowerCase() }
      });
      sendApiError(request, response, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      return;
    }

    await regenerateSession(request);
    request.session.userId = user.id;
    request.authenticatedUser = user;
    request.session.authenticatedAt = Date.now();
    request.session.csrfToken = randomBytes(32).toString("base64url");
    await recordRequestAudit(auditService, request, {
      action: "AUTH_LOGIN",
      entityType: "User",
      entityId: user.id
    });
    await saveSession(request);
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ user, csrfToken: request.session.csrfToken });
  });

  router.get("/me", requireAuthenticated(authService), (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ user: request.authenticatedUser });
  });

  router.post("/logout", requireAuthenticated(authService), async (request, response) => {
    const userId = request.authenticatedUser?.id;
    await recordRequestAudit(auditService, request, {
      action: "AUTH_LOGOUT",
      entityType: "User",
      entityId: userId ?? null
    });
    await destroySession(request);
    response.clearCookie(cookieName, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "lax",
      path: "/"
    });
    response.status(204).end();
  });

  return router;
}
