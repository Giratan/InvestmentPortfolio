import type { AuditEventInput, AuditEventPage, AuditEventQuery } from "../audit/AuditTypes.js";

export interface AuditEventRepository {
  create(event: AuditEventInput): Promise<void>;
  list(query: AuditEventQuery): Promise<AuditEventPage>;
}
