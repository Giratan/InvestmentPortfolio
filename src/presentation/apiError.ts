import type { Request, Response } from "express";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

export function apiErrorBody(
  request: Request,
  code: string,
  message: string,
  details?: unknown
): ApiErrorBody {
  return {
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details })
    },
    ...(request.requestId ? { requestId: request.requestId } : {})
  };
}

export function sendApiError(
  request: Request,
  response: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown
): void {
  response.status(status).json(apiErrorBody(request, code, message, details));
}
