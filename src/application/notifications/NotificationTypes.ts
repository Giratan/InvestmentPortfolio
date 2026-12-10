export type NotificationTypeValue =
  | "DIVIDEND_UPCOMING"
  | "PRICE_MOVE"
  | "ANALYSIS_READY"
  | "GOAL_PROGRESS"
  | "SYSTEM";

export interface NotificationView {
  id: string;
  type: NotificationTypeValue;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  readAt?: string;
  createdAt: string;
}

export interface NotificationInput {
  userId: string;
  type: NotificationTypeValue;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  dedupeKey: string;
}

export interface NotificationPage {
  items: readonly NotificationView[];
  unreadCount: number;
}
