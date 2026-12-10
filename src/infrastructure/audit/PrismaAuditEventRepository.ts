import { Prisma, PrismaClient } from "@prisma/client";
import type { AuditEventRepository } from "../../application/ports/AuditEventRepository.js";
import type {
  AuditEventInput,
  AuditEventPage,
  AuditEventQuery,
  AuditEventView
} from "../../application/audit/AuditTypes.js";

interface AuditCursor {
  createdAt: string;
  id: string;
}

function encodeCursor(event: { id: string; createdAt: Date }): string {
  return Buffer.from(JSON.stringify({
    createdAt: event.createdAt.toISOString(),
    id: event.id
  })).toString("base64url");
}

function decodeCursor(cursor: string): AuditCursor | null {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    );
    if (
      typeof parsed !== "object" || parsed === null ||
      typeof (parsed as AuditCursor).createdAt !== "string" ||
      typeof (parsed as AuditCursor).id !== "string" ||
      !Number.isFinite(new Date((parsed as AuditCursor).createdAt).getTime())
    ) {
      return null;
    }
    return parsed as AuditCursor;
  } catch {
    return null;
  }
}

function toView(record: {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Prisma.JsonValue | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}): AuditEventView {
  return {
    id: record.id,
    userId: record.userId,
    action: record.action,
    entityType: record.entityType,
    entityId: record.entityId,
    details: record.details && typeof record.details === "object" &&
      !Array.isArray(record.details)
      ? record.details as Record<string, unknown>
      : null,
    ipAddress: record.ipAddress,
    userAgent: record.userAgent,
    createdAt: record.createdAt.toISOString()
  };
}

export class PrismaAuditEventRepository implements AuditEventRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(event: AuditEventInput): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        userId: event.userId ?? null,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId ?? null,
        details: event.details == null
          ? undefined
          : event.details as Prisma.InputJsonValue,
        ipAddress: event.ipAddress ?? null,
        userAgent: event.userAgent ?? null
      }
    });
  }

  async list(query: AuditEventQuery): Promise<AuditEventPage> {
    const where: Prisma.AuditEventWhereInput = {};
    if (query.userId) {
      where.userId = query.userId;
    }
    if (query.action) {
      where.action = query.action;
    }
    if (query.entityType) {
      where.entityType = query.entityType;
    }
    if (query.from || query.through) {
      where.createdAt = {};
      if (query.from) {
        where.createdAt.gte = new Date(`${query.from}T00:00:00.000Z`);
      }
      if (query.through) {
        where.createdAt.lt = new Date(
          new Date(`${query.through}T00:00:00.000Z`).getTime() + 86_400_000
        );
      }
    }
    const andClauses: Prisma.AuditEventWhereInput[] = [];
    if (query.subjectUserId) {
      andClauses.push({
        OR: [
          { userId: query.subjectUserId },
          { entityType: "User", entityId: query.subjectUserId }
        ]
      });
    }
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      if (!cursor) {
        return { items: [], nextCursor: null };
      }
      const cursorDate = new Date(cursor.createdAt);
      andClauses.push({
        OR: [
          { createdAt: { lt: cursorDate } },
          { createdAt: cursorDate, id: { lt: cursor.id } }
        ]
      });
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    const records = await this.prisma.auditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1
    });
    const page = records.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toView),
      nextCursor: records.length > query.limit && last
        ? encodeCursor(last)
        : null
    };
  }
}
