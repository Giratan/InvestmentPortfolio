import { Prisma, PrismaClient } from "@prisma/client";
import type {
  IdempotencyBeginResult,
  IdempotencyStore
} from "../../application/ports/IdempotencyStore.js";

const PENDING_TTL_MS = 2 * 60 * 1000;

interface BeginInput {
  userId: string;
  method: string;
  route: string;
  key: string;
  requestHash: string;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class PrismaIdempotencyStore implements IdempotencyStore {
  constructor(private readonly prisma: PrismaClient) {}

  private async createPending(input: BeginInput): Promise<string | null> {
    try {
      const record = await this.prisma.idempotencyRecord.create({
        data: {
          userId: input.userId,
          method: input.method,
          route: input.route,
          key: input.key,
          requestHash: input.requestHash,
          status: "PENDING"
        },
        select: { id: true }
      });
      return record.id;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return null;
      }
      throw error;
    }
  }

  async begin(input: BeginInput): Promise<IdempotencyBeginResult> {
    const where = {
      userId_method_route_key: {
        userId: input.userId,
        method: input.method,
        route: input.route,
        key: input.key
      }
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const existing = await this.prisma.idempotencyRecord.findUnique({ where });
      if (!existing) {
        const recordId = await this.createPending(input);
        if (recordId) {
          return { kind: "execute", recordId };
        }
        continue;
      }

      if (existing.status === "COMPLETED") {
        if (existing.requestHash !== input.requestHash) {
          return { kind: "key_reused" };
        }
        return {
          kind: "replay",
          statusCode: existing.responseStatus ?? 200,
          body: existing.responseBody ?? null
        };
      }

      const pendingAge = Date.now() - existing.updatedAt.getTime();
      if (pendingAge < PENDING_TTL_MS) {
        return { kind: "in_progress" };
      }

      await this.prisma.idempotencyRecord.delete({ where: { id: existing.id } });
    }

    return { kind: "in_progress" };
  }

  async complete(recordId: string, statusCode: number, body: unknown): Promise<void> {
    await this.prisma.idempotencyRecord.update({
      where: { id: recordId },
      data: {
        status: "COMPLETED",
        responseStatus: statusCode,
        responseBody: body === undefined ? Prisma.JsonNull : body as Prisma.InputJsonValue
      }
    });
  }

  async abandon(recordId: string): Promise<void> {
    await this.prisma.idempotencyRecord.delete({ where: { id: recordId } }).catch(() => undefined);
  }
}
