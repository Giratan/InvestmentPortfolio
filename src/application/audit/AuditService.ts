import type { AuditEventRepository } from "../ports/AuditEventRepository.js";
import type {
  AuditEventInput,
  AuditEventPage,
  AuditEventQuery
} from "./AuditTypes.js";

export class AuditService {
  constructor(
    private readonly auditEvents: AuditEventRepository,
    private readonly onRecordError: (error: unknown) => void = () => undefined
  ) {}

  async record(event: AuditEventInput): Promise<void> {
    try {
      await this.auditEvents.create(event);
    } catch (error: unknown) {
      this.onRecordError(error);
    }
  }

  async list(query: AuditEventQuery): Promise<AuditEventPage> {
    return this.auditEvents.list(query);
  }
}
