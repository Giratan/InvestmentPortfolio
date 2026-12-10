import type { RequestHandler } from "express";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuthenticatedUser, UserRole } from "../application/auth/AuthTypes.js";
import { sendApiError } from "./apiError.js";

const maximumSessionAgeMs = 12 * 60 * 60 * 1000;

export function requireAuthenticated(authService: AuthService): RequestHandler {
  return async (request, response, next) => {
    const { userId, authenticatedAt } = request.session;
    if (!userId || !authenticatedAt || Date.now() - authenticatedAt > maximumSessionAgeMs) {
      await destroySession(request);
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }

    const user = await authService.getActiveUser(userId);
    if (!user) {
      await destroySession(request);
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }

    request.authenticatedUser = user;
    next();
  };
}

function destroySession(request: Express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => error ? reject(error) : resolve());
  });
}

export function requireRole(role: UserRole): RequestHandler {
  return (request, response, next) => {
    const user: AuthenticatedUser | undefined = request.authenticatedUser;
    if (!user) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }

    if (user.role !== role) {
      sendApiError(request, response, 403, "INSUFFICIENT_PERMISSIONS", "Insufficient permissions.");
      return;
    }

    next();
  };
}
