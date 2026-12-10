export type GoalTypeValue = "PORTFOLIO_VALUE" | "MONTHLY_INCOME";

export interface GoalView {
  id: string;
  name: string;
  type: GoalTypeValue;
  targetAmount: string;
  targetDate?: string;
  portfolioId?: string;
  progress?: {
    currentAmount: string;
    currencyCode: string;
    percentComplete: string;
    onTrack: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface GoalInput {
  name: string;
  type: GoalTypeValue;
  targetAmount: string;
  targetDate?: string;
  portfolioId?: string;
}
