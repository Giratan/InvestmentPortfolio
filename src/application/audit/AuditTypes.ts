export interface AuditEventInput {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditEventView {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditEventQuery {
  limit: number;
  cursor?: string;
  userId?: string;
  subjectUserId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  through?: string;
}

export interface AuditEventPage {
  items: readonly AuditEventView[];
  nextCursor: string | null;
}
