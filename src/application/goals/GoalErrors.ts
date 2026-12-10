export class GoalNotFoundError extends Error {
  constructor() {
    super("Goal was not found.");
  }
}

export class InvalidGoalError extends Error {}
