import { Router } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { PortfolioValuationService } from "../application/portfolio/PortfolioValuationService.js";
import type { RebalanceService } from "../application/portfolio/RebalanceService.js";
import type { BenchmarkComparisonService } from "../application/portfolio/BenchmarkComparisonService.js";
import { PortfolioNotFoundError } from "../application/portfolio/PortfolioErrors.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const portfolioIdSchema = z.string().trim().min(1).max(191);

export function createValuationRouter(
  authService: AuthService,
  valuationService: PortfolioValuationService,
  rebalanceService: RebalanceService,
  benchmarkComparisonService: BenchmarkComparisonService
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/:id/valuation", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio identifier.");
      return;
    }
    try {
      response.status(200).json(await valuationService.getValuation(userId, portfolioId.data));
    } catch (error) {
      if (error instanceof PortfolioNotFoundError) {
        sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
        return;
      }
      throw error;
    }
  });

  router.get("/:id/rebalancing", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio identifier.");
      return;
    }
    try {
      response.status(200).json(await rebalanceService.plan(userId, portfolioId.data));
    } catch (error) {
      if (error instanceof PortfolioNotFoundError) {
        sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
        return;
      }
      throw error;
    }
  });

  router.get("/:id/benchmark", async (request, response) => {
    const userId = request.authenticatedUser?.id;
    const portfolioId = portfolioIdSchema.safeParse(request.params.id);
    if (!userId) {
      sendApiError(request, response, 401, "AUTHENTICATION_REQUIRED", "Authentication required.");
      return;
    }
    if (!portfolioId.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_ID", "Invalid portfolio identifier.");
      return;
    }
    try {
      response.status(200).json(await benchmarkComparisonService.compare(userId, portfolioId.data));
    } catch (error) {
      if (error instanceof PortfolioNotFoundError) {
        sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
        return;
      }
      throw error;
    }
  });

  return router;
}
