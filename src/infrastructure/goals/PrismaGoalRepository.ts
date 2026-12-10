import { Prisma, PrismaClient } from "@prisma/client";
import type { GoalRepository } from "../../application/ports/GoalRepository.js";
import type { GoalInput, GoalView } from "../../application/goals/GoalTypes.js";

const select = {
  id: true,
  name: true,
  type: true,
  targetAmount: true,
  targetDate: true,
  portfolioId: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.GoalSelect;

type Record = Prisma.GoalGetPayload<{ select: typeof select }>;

function toView(record: Record): GoalView {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    targetAmount: record.targetAmount.toString(),
    ...(record.targetDate ? { targetDate: record.targetDate.toISOString().slice(0, 10) } : {}),
    ...(record.portfolioId ? { portfolioId: record.portfolioId } : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString()
  };
}

export class PrismaGoalRepository implements GoalRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listForUser(userId: string): Promise<readonly GoalView[]> {
    const records = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select
    });
    return records.map(toView);
  }

  async findOwnedBy(userId: string, goalId: string): Promise<GoalView | null> {
    const record = await this.prisma.goal.findFirst({ where: { id: goalId, userId }, select });
    return record ? toView(record) : null;
  }

  async create(userId: string, input: GoalInput): Promise<GoalView> {
    const record = await this.prisma.goal.create({
      data: {
        user: { connect: { id: userId } },
        name: input.name,
        type: input.type,
        targetAmount: new Prisma.Decimal(input.targetAmount),
        ...(input.targetDate ? { targetDate: new Date(`${input.targetDate}T00:00:00.000Z`) } : {}),
        ...(input.portfolioId ? { portfolio: { connect: { id: input.portfolioId } } } : {})
      },
      select
    });
    return toView(record);
  }

  async update(userId: string, goalId: string, input: GoalInput): Promise<GoalView | null> {
    const existing = await this.prisma.goal.findFirst({ where: { id: goalId, userId } });
    if (!existing) {
      return null;
    }
    const record = await this.prisma.goal.update({
      where: { id: goalId },
      data: {
        name: input.name,
        type: input.type,
        targetAmount: new Prisma.Decimal(input.targetAmount),
        targetDate: input.targetDate ? new Date(`${input.targetDate}T00:00:00.000Z`) : null,
        portfolioId: input.portfolioId ?? null
      },
      select
    });
    return toView(record);
  }

  async delete(userId: string, goalId: string): Promise<boolean> {
    const result = await this.prisma.goal.deleteMany({ where: { id: goalId, userId } });
    return result.count > 0;
  }
}
