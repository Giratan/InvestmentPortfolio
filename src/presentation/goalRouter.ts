import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { GoalService } from "../application/goals/GoalService.js";
import { GoalNotFoundError, InvalidGoalError } from "../application/goals/GoalErrors.js";
import { PortfolioNotFoundError } from "../application/portfolio/PortfolioErrors.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const idSchema = z.string().trim().min(1).max(191);
const decimalSchema = z.string().regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/);
const dateSchema = z.iso.date();

const goalSchema = z.object({
  name: z.string().trim().min(1).max(191),
  type: z.enum(["PORTFOLIO_VALUE", "MONTHLY_INCOME"]),
  targetAmount: decimalSchema,
  targetDate: dateSchema.optional(),
  portfolioId: idSchema.optional()
}).strict();

function respondWithGoalError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidGoalError) {
    sendApiError(request, response, 400, "INVALID_GOAL", error.message);
    return true;
  }
  if (error instanceof GoalNotFoundError) {
    sendApiError(request, response, 404, "GOAL_NOT_FOUND", "Goal was not found.");
    return true;
  }
  if (error instanceof PortfolioNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
    return true;
  }
  return false;
}

function userId(request: Request, response: Response): string | null {
  const id = request.authenticatedUser?.id;
  if (!id) {
    sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
    return null;
  }
  return id;
}

export function createGoalRouter(
  authService: AuthService,
  goalService: GoalService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    response.status(200).json({ items: await goalService.list(id) });
  });

  router.post("/", async (request, response) => {
    const id = userId(request, response);
    if (!id) return;
    const parsed = goalSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_GOAL", "Invalid goal request.");
      return;
    }
    try {
      response.status(201).json({ goal: await goalService.create(id, parsed.data) });
    } catch (error) {
      if (!respondWithGoalError(error, request, response)) throw error;
    }
  });

  router.get("/:id", async (request, response) => {
    const id = userId(request, response);
    const goalId = idSchema.safeParse(request.params.id);
    if (!id) return;
    if (!goalId.success) {
      sendApiError(request, response, 400, "INVALID_GOAL_ID", "Invalid goal identifier.");
      return;
    }
    try {
      response.status(200).json({ goal: await goalService.get(id, goalId.data) });
    } catch (error) {
      if (!respondWithGoalError(error, request, response)) throw error;
    }
  });

  router.put("/:id", async (request, response) => {
    const id = userId(request, response);
    const goalId = idSchema.safeParse(request.params.id);
    const parsed = goalSchema.safeParse(request.body);
    if (!id) return;
    if (!goalId.success) {
      sendApiError(request, response, 400, "INVALID_GOAL_ID", "Invalid goal identifier.");
      return;
    }
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_GOAL", "Invalid goal request.");
      return;
    }
    try {
      response.status(200).json({ goal: await goalService.update(id, goalId.data, parsed.data) });
    } catch (error) {
      if (!respondWithGoalError(error, request, response)) throw error;
    }
  });

  router.delete("/:id", async (request, response) => {
    const id = userId(request, response);
    const goalId = idSchema.safeParse(request.params.id);
    if (!id) return;
    if (!goalId.success) {
      sendApiError(request, response, 400, "INVALID_GOAL_ID", "Invalid goal identifier.");
      return;
    }
    try {
      await goalService.remove(id, goalId.data);
      response.status(204).end();
    } catch (error) {
      if (!respondWithGoalError(error, request, response)) throw error;
    }
  });

  return router;
}
