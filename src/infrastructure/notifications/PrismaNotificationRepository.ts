import { Prisma, PrismaClient } from "@prisma/client";
import type { NotificationRepository } from "../../application/ports/NotificationRepository.js";
import type {
  NotificationInput,
  NotificationPage,
  NotificationView
} from "../../application/notifications/NotificationTypes.js";

const select = {
  id: true,
  type: true,
  title: true,
  body: true,
  entityType: true,
  entityId: true,
  readAt: true,
  createdAt: true
} satisfies Prisma.NotificationSelect;

type Record = Prisma.NotificationGetPayload<{ select: typeof select }>;

function toView(record: Record): NotificationView {
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    body: record.body,
    ...(record.entityType ? { entityType: record.entityType } : {}),
    ...(record.entityId ? { entityId: record.entityId } : {}),
    ...(record.readAt ? { readAt: record.readAt.toISOString() } : {}),
    createdAt: record.createdAt.toISOString()
  };
}

export class PrismaNotificationRepository implements NotificationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listForUser(
    userId: string,
    options: { limit: number; unreadOnly?: boolean }
  ): Promise<NotificationPage> {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(options.unreadOnly ? { readAt: null } : {})
    };
    const [records, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: options.limit,
        select
      }),
      this.unreadCount(userId)
    ]);
    return { items: records.map(toView), unreadCount };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async create(input: NotificationInput): Promise<NotificationView | null> {
    try {
      const record = await this.prisma.notification.create({
        data: {
          user: { connect: { id: input.userId } },
          type: input.type,
          title: input.title,
          body: input.body,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          dedupeKey: input.dedupeKey
        },
        select
      });
      return toView(record);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return null;
      }
      throw error;
    }
  }

  async markRead(userId: string, notificationId: string): Promise<NotificationView | null> {
    const record = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select
    });
    if (!record) {
      return null;
    }
    if (record.readAt === null) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { readAt: new Date() }
      });
      return { ...toView(record), readAt: new Date().toISOString() };
    }
    return toView(record);
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() }
    });
    return result.count;
  }
}
