import type { AuditEventRepository } from "../ports/AuditEventRepository.js";
import type {
  AuditEventInput,
  AuditEventPage,
  AuditEventQuery
} from "./AuditTypes.js";

export class AuditService {
  constructor(private readonly auditEvents: AuditEventRepository) {}

  async record(event: AuditEventInput): Promise<void> {
    try {
      await this.auditEvents.create(event);
    } catch (error: unknown) {
      console.error("Audit event recording failed.", error);
    }
  }

  async list(query: AuditEventQuery): Promise<AuditEventPage> {
    return this.auditEvents.list(query);
  }
}
