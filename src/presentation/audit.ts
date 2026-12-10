import type { Request } from "express";
import type { AuditService } from "../application/audit/AuditService.js";
import type { AuditEventInput } from "../application/audit/AuditTypes.js";

export interface AuditRequestEvent {
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
}

export function requestAuditInput(
  request: Request,
  event: AuditRequestEvent
): AuditEventInput {
  return {
    userId: request.authenticatedUser?.id ?? null,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId ?? null,
    details: event.details ?? null,
    ipAddress: request.ip ?? null,
    userAgent: request.get("user-agent") ?? null
  };
}

export async function recordRequestAudit(
  auditService: AuditService,
  request: Request,
  event: AuditRequestEvent
): Promise<void> {
  await auditService.record(requestAuditInput(request, event));
}
