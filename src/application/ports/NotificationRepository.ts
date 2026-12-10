import type {
  NotificationInput,
  NotificationPage,
  NotificationView
} from "../notifications/NotificationTypes.js";

export interface NotificationRepository {
  listForUser(userId: string, options: { limit: number; unreadOnly?: boolean }): Promise<NotificationPage>;
  unreadCount(userId: string): Promise<number>;
  create(input: NotificationInput): Promise<NotificationView | null>;
  markRead(userId: string, notificationId: string): Promise<NotificationView | null>;
  markAllRead(userId: string): Promise<number>;
}
