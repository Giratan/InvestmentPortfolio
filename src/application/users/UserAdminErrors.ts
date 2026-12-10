export class UserNotFoundError extends Error {
  constructor() {
    super("User was not found.");
    this.name = "UserNotFoundError";
  }
}

export class SelfAccountModificationError extends Error {
  constructor() {
    super("Administrators cannot deactivate or demote their own account.");
    this.name = "SelfAccountModificationError";
  }
}
