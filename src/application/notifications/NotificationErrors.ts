export class NotificationNotFoundError extends Error {
  constructor() {
    super("Notification was not found.");
  }
}
