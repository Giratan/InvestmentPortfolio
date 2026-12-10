import { randomUUID } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { logger } from "../infrastructure/logging/logger.js";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const REQUEST_ID_HEADER = "x-request-id";

export const requestContext: RequestHandler = (
  request: Request,
  response: Response,
  next: NextFunction
) => {
  const incoming = request.get(REQUEST_ID_HEADER);
  const requestId = incoming && REQUEST_ID_PATTERN.test(incoming)
    ? incoming
    : randomUUID();
  request.requestId = requestId;
  response.setHeader(REQUEST_ID_HEADER, requestId);
  next();
};

export const httpLogger: RequestHandler = (
  request: Request,
  response: Response,
  next: NextFunction
) => {
  const startedAt = process.hrtime.bigint();
  response.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    logger.info(
      {
        requestId: request.requestId,
        method: request.method,
        path: request.originalUrl,
        status: response.statusCode,
        durationMs: Math.round(durationMs * 100) / 100
      },
      "http_request"
    );
  });
  next();
};
