import type { GoalRepository } from "../ports/GoalRepository.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { PortfolioValuationService } from "../portfolio/PortfolioValuationService.js";
import type { CorporateActionService } from "../corporateActions/CorporateActionService.js";
import { isValidAmount, parseScaled, scaledDiv, scaledMul, scaledToString } from "../shared/scaledDecimal.js";
import { GoalNotFoundError, InvalidGoalError } from "./GoalErrors.js";
import type { GoalInput, GoalView } from "./GoalTypes.js";
import { PortfolioNotFoundError } from "../portfolio/PortfolioErrors.js";

function validate(input: GoalInput): GoalInput {
  const name = input.name.trim();
  if (name.length === 0 || name.length > 191) {
    throw new InvalidGoalError("Goal name must be between 1 and 191 characters.");
  }
  if (!isValidAmount(input.targetAmount) || parseScaled(input.targetAmount) <= 0n) {
    throw new InvalidGoalError("Target amount must be a positive decimal.");
  }
  return { ...input, name, targetAmount: input.targetAmount };
}

export class GoalService {
  constructor(
    private readonly repository: GoalRepository,
    private readonly portfolioRepository: PortfolioRepository,
    private readonly valuationService: PortfolioValuationService,
    private readonly corporateActionService: CorporateActionService,
    private readonly now: () => Date = () => new Date()
  ) {}

  async list(userId: string): Promise<readonly GoalView[]> {
    const goals = await this.repository.listForUser(userId);
    return Promise.all(goals.map((goal) => this.withProgress(userId, goal)));
  }

  async get(userId: string, goalId: string): Promise<GoalView> {
    const goal = await this.repository.findOwnedBy(userId, goalId);
    if (!goal) {
      throw new GoalNotFoundError();
    }
    return this.withProgress(userId, goal);
  }

  async create(userId: string, input: GoalInput): Promise<GoalView> {
    const validated = validate(input);
    if (validated.portfolioId) {
      await this.assertPortfolioOwned(userId, validated.portfolioId);
    }
    const goal = await this.repository.create(userId, validated);
    return this.withProgress(userId, goal);
  }

  async update(userId: string, goalId: string, input: GoalInput): Promise<GoalView> {
    const validated = validate(input);
    if (validated.portfolioId) {
      await this.assertPortfolioOwned(userId, validated.portfolioId);
    }
    const updated = await this.repository.update(userId, goalId, validated);
    if (!updated) {
      throw new GoalNotFoundError();
    }
    return this.withProgress(userId, updated);
  }

  async remove(userId: string, goalId: string): Promise<void> {
    const deleted = await this.repository.delete(userId, goalId);
    if (!deleted) {
      throw new GoalNotFoundError();
    }
  }

  private async assertPortfolioOwned(userId: string, portfolioId: string): Promise<void> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
  }

  private async withProgress(userId: string, goal: GoalView): Promise<GoalView> {
    let current: { amount: string; currencyCode: string } | null = null;
    if (goal.type === "PORTFOLIO_VALUE" && goal.portfolioId) {
      const valuation = await this.valuationService.getValuation(userId, goal.portfolioId);
      current = {
        amount: valuation.totals.totalPortfolioValue,
        currencyCode: valuation.portfolioCurrencyCode
      };
    } else if (goal.type === "MONTHLY_INCOME") {
      const portfolios = await this.portfolioRepository.listOwnedBy(userId);
      const dividends = await Promise.all(
        portfolios.map((portfolio) =>
          this.corporateActionService.portfolioDividends(userId, portfolio.id)
        )
      );
      let monthly = 0n;
      let currencyCode: string | null = null;
      for (const result of dividends) {
        const annual = result.positions.reduce((sum, position) => {
          if (position.expectedAnnualIncomePortfolioCurrency === undefined) {
            return sum;
          }
          return sum + parseScaled(position.expectedAnnualIncomePortfolioCurrency);
        }, 0n);
        if (annual <= 0n) {
          continue;
        }
        if (currencyCode === null) {
          currencyCode = result.portfolioCurrencyCode;
        }
        if (result.portfolioCurrencyCode === currencyCode) {
          monthly += scaledDiv(annual, parseScaled("12"));
        }
      }
      if (monthly > 0n && currencyCode !== null) {
        current = { amount: scaledToString(monthly), currencyCode };
      }
    }

    if (!current) {
      return { ...goal, progress: undefined };
    }

    const target = parseScaled(goal.targetAmount);
    const currentScaled = parseScaled(current.amount);
    const percent = target > 0n
      ? scaledToString(scaledMul(scaledDiv(currentScaled, target), parseScaled("100")))
      : "0";
    let onTrack = true;
    if (goal.targetDate) {
      const daysLeft = (new Date(`${goal.targetDate}T00:00:00.000Z`).getTime() - this.now().getTime()) / 86_400_000;
      const percentNum = Number(percent);
      const elapsedRatio = daysLeft <= 0 ? 1 : Math.max(0, 1 - daysLeft / 365);
      onTrack = percentNum >= elapsedRatio * 100 * 0.8;
    }
    return {
      ...goal,
      progress: {
        currentAmount: current.amount,
        currencyCode: current.currencyCode,
        percentComplete: percent,
        onTrack
      }
    };
  }
}
