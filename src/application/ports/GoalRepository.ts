import type { GoalInput, GoalView } from "../goals/GoalTypes.js";

export interface GoalRepository {
  listForUser(userId: string): Promise<readonly GoalView[]>;
  findOwnedBy(userId: string, goalId: string): Promise<GoalView | null>;
  create(userId: string, input: GoalInput): Promise<GoalView>;
  update(userId: string, goalId: string, input: GoalInput): Promise<GoalView | null>;
  delete(userId: string, goalId: string): Promise<boolean>;
}
