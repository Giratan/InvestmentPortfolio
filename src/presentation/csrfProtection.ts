import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { RequestHandler } from "express";
import { sendApiError } from "./apiError.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export const csrfProtection: RequestHandler = (
  request: Request,
  response: Response,
  next: NextFunction
) => {
  if (safeMethods.has(request.method)) {
    next();
    return;
  }

  const expected = request.session?.csrfToken;
  const provided = request.get("x-csrf-token");

  if (!expected || !provided) {
    sendApiError(request, response, 403, "CSRF_TOKEN_INVALID", "CSRF token is missing or invalid.");
    return;
  }

  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (
    expectedBytes.length !== providedBytes.length
    || !timingSafeEqual(expectedBytes, providedBytes)
  ) {
    sendApiError(request, response, 403, "CSRF_TOKEN_INVALID", "CSRF token is missing or invalid.");
    return;
  }

  next();
};
