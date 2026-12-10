import { createHash } from "node:crypto";
import { z } from "zod";
import type { Request, Response } from "express";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import { logger } from "../infrastructure/logging/logger.js";
import { sendApiError } from "./apiError.js";

const idempotencyKeySchema = z.string().min(1).max(128);

export interface IdempotentResult {
  status: number;
  body: unknown;
}

export async function respondIdempotent(
  store: IdempotencyStore,
  request: Request,
  response: Response,
  route: string,
  execute: () => Promise<IdempotentResult>
): Promise<void> {
  const key = request.get("idempotency-key");
  const userId = request.authenticatedUser?.id;

  if (!key || !userId) {
    const result = await execute();
    response.status(result.status).json(result.body);
    return;
  }

  if (!idempotencyKeySchema.safeParse(key).success) {
    sendApiError(request, response, 400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key header is invalid.");
    return;
  }

  const requestHash = createHash("sha256")
    .update(request.method)
    .update("\n")
    .update(route)
    .update("\n")
    .update(typeof request.body === "string" ? request.body : JSON.stringify(request.body ?? null))
    .digest("hex");

  const begin = await store.begin({
    userId,
    method: request.method,
    route,
    key,
    requestHash
  });

  if (begin.kind === "replay") {
    response.status(begin.statusCode).json(begin.body);
    return;
  }
  if (begin.kind === "in_progress") {
    sendApiError(request, response, 409, "IDEMPOTENCY_IN_PROGRESS", "A request with this Idempotency-Key is still being processed.");
    return;
  }
  if (begin.kind === "key_reused") {
    sendApiError(request, response, 422, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used with a different request payload.");
    return;
  }

  try {
    const result = await execute();
    try {
      await store.complete(begin.recordId, result.status, result.body);
    } catch (error) {
      logger.warn({ requestId: request.requestId, error }, "idempotency record completion failed");
    }
    response.status(result.status).json(result.body);
  } catch (error) {
    await store.abandon(begin.recordId);
    throw error;
  }
}
