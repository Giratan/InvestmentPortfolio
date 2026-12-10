import express, { Router, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import session from "express-session";
import swaggerUi from "swagger-ui-express";
import type { AccountService } from "../application/accounts/AccountService.js";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { BenchmarkRateService } from "../application/benchmarkRates/BenchmarkRateService.js";
import type { CatalogService } from "../application/catalog/CatalogService.js";
import type { CurrencyRateService } from "../application/currencyRates/CurrencyRateService.js";
import type { CorporateActionService } from "../application/corporateActions/CorporateActionService.js";
import type { MarketDataProviderService } from "../application/marketData/MarketDataProviderService.js";
import type { HistoricalQuoteImportService } from "../application/marketData/HistoricalQuoteImportService.js";
import type { PortfolioAnalysisService } from "../application/portfolio/PortfolioAnalysisService.js";
import type { PortfolioReportService } from "../application/portfolio/PortfolioReportService.js";
import type { PortfolioService } from "../application/portfolio/PortfolioService.js";
import type { PortfolioTradeService } from "../application/portfolio/PortfolioTradeService.js";
import type { PortfolioValuationService } from "../application/portfolio/PortfolioValuationService.js";
import type { RebalanceService } from "../application/portfolio/RebalanceService.js";
import type { WatchlistService } from "../application/watchlists/WatchlistService.js";
import type { GoalService } from "../application/goals/GoalService.js";
import type { NotificationService } from "../application/notifications/NotificationService.js";
import type { TaxReportService } from "../application/portfolio/TaxReportService.js";
import type { BenchmarkComparisonService } from "../application/portfolio/BenchmarkComparisonService.js";
import type { QuoteService } from "../application/quotes/QuoteService.js";
import type { QuoteCoverageService } from "../application/quotes/QuoteCoverageService.js";
import type { ProviderQuoteFetchService } from "../application/marketData/ProviderQuoteFetchService.js";
import type { PrivateQuoteCsvService } from "../application/quotes/PrivateQuoteCsvService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import type { UserAdminService } from "../application/users/UserAdminService.js";
import type { UserActivityInsightsService } from "../application/activity/UserActivityInsightsService.js";
import { logger } from "../infrastructure/logging/logger.js";
import { sendApiError } from "./apiError.js";
import { createAccountRouter } from "./accountRouter.js";
import { createActivityRouter } from "./activityRouter.js";
import { createAuthRouter } from "./authRouter.js";
import { createAuditRouter } from "./auditRouter.js";
import { createBenchmarkRateRouter } from "./benchmarkRateRouter.js";
import { createCatalogRouter } from "./catalogRouter.js";
import { createCurrencyRateRouter } from "./currencyRateRouter.js";
import { createCorporateActionRouter } from "./corporateActionRouter.js";
import { createWatchlistRouter } from "./watchlistRouter.js";
import { createGoalRouter } from "./goalRouter.js";
import { createNotificationRouter } from "./notificationRouter.js";
import { createMarketDataProviderRouter } from "./marketDataProviderRouter.js";
import { createPortfolioRouter } from "./portfolioRouter.js";
import { createQuoteRouter } from "./quoteRouter.js";
import { createPrivateQuoteRouter } from "./privateQuoteRouter.js";
import { createTradeRouter } from "./tradeRouter.js";
import { createValuationRouter } from "./valuationRouter.js";
import { createUserAdminRouter } from "./userAdminRouter.js";
import { csrfProtection } from "./csrfProtection.js";
import { httpLogger, requestContext } from "./requestContext.js";
import openApiDocument from "./openapi.js";

interface AppOptions {
  authService: AuthService;
  auditService: AuditService;
  accountService: AccountService;
  currencyRateService: CurrencyRateService;
  corporateActionService: CorporateActionService;
  benchmarkRateService: BenchmarkRateService;
  catalogService: CatalogService;
  marketDataProviderService: MarketDataProviderService;
  historicalQuoteImportService: HistoricalQuoteImportService;
  portfolioAnalysisService: PortfolioAnalysisService;
  portfolioReportService: PortfolioReportService;
  portfolioService: PortfolioService;
  portfolioTradeService: PortfolioTradeService;
  taxReportService: TaxReportService;
  portfolioValuationService: PortfolioValuationService;
  rebalanceService: RebalanceService;
  watchlistService: WatchlistService;
  goalService: GoalService;
  notificationService: NotificationService;
  benchmarkComparisonService: BenchmarkComparisonService;
  quoteService: QuoteService;
  quoteCoverageService: QuoteCoverageService;
  providerQuoteFetchService: ProviderQuoteFetchService;
  privateQuoteCsvService: PrivateQuoteCsvService;
  userAdminService: UserAdminService;
  userActivityInsightsService: UserActivityInsightsService;
  idempotencyStore: IdempotencyStore;
  sessionSecret: string;
  sessionStore: session.Store;
  secureCookies: boolean;
  trustProxyHops: number;
  readinessCheck?: () => Promise<boolean>;
  apiDocsEnabled?: boolean;
}

export function createApp(options: AppOptions) {
  const app = express();
  const cookieName = options.secureCookies ? "__Host-investment.sid" : "investment.sid";

  if (options.trustProxyHops > 0) {
    app.set("trust proxy", options.trustProxyHops);
  }
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "1mb" }));
  app.use(requestContext);
  app.use(httpLogger);
  app.use(session({
    name: cookieName,
    secret: options.sessionSecret,
    store: options.sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: options.secureCookies,
      sameSite: "lax",
      maxAge: 30 * 60 * 1000,
      path: "/"
    }
  }));
  app.use(csrfProtection);

  app.get("/api/health/live", (_request, response) => {
    response.status(200).json({
      status: "ok",
      service: "investment-portfolio-server"
    });
  });

  app.get("/api/health/ready", async (request, response) => {
    if (!options.readinessCheck) {
      response.status(200).json({ status: "ready" });
      return;
    }
    try {
      const ready = await options.readinessCheck();
      response.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready"
      });
    } catch (error) {
      logger.error(
        { requestId: request.requestId, error },
        "readiness check failed"
      );
      response.status(503).json({ status: "not_ready" });
    }
  });

  app.get("/api/health", async (_request, response) => {
    response.status(200).json({
      status: "ok",
      service: "investment-portfolio-server"
    });
  });

  const apiDocsEnabled = options.apiDocsEnabled !== false;
  if (apiDocsEnabled) {
    app.get("/openapi.json", (_request, response) => {
      response.status(200).json(openApiDocument);
    });
  }

  const apiRouter = Router();
  apiRouter.use("/auth", createAuthRouter(
    options.authService,
    options.auditService,
    cookieName,
    options.secureCookies
  ));
  apiRouter.use("/activity-events", createActivityRouter(
    options.authService,
    options.auditService,
    options.userActivityInsightsService
  ));
  apiRouter.use("/audit-events", createAuditRouter(
    options.authService,
    options.auditService
  ));
  apiRouter.use("/accounts", createAccountRouter(
    options.authService,
    options.accountService,
    options.auditService,
    options.idempotencyStore
  ));
  apiRouter.use("/notifications", createNotificationRouter(
    options.authService,
    options.notificationService
  ));
  apiRouter.use("/goals", createGoalRouter(
    options.authService,
    options.goalService
  ));
  apiRouter.use("/watchlists", createWatchlistRouter(
    options.authService,
    options.watchlistService
  ));
  apiRouter.use("/corporate-actions", createCorporateActionRouter(
    options.authService,
    options.corporateActionService,
    options.auditService,
    options.idempotencyStore
  ));
  apiRouter.use("/currency-rates", createCurrencyRateRouter(
    options.authService,
    options.currencyRateService,
    options.auditService
  ));
  apiRouter.use("/catalog", createCatalogRouter(
    options.authService,
    options.catalogService,
    options.auditService
  ));
  apiRouter.use(
    "/market-data",
    createMarketDataProviderRouter(
      options.authService,
      options.marketDataProviderService,
      options.auditService,
      options.historicalQuoteImportService,
      options.idempotencyStore
    )
  );
  apiRouter.use(
    "/market-data/benchmark-rates",
    createBenchmarkRateRouter(
      options.authService,
      options.benchmarkRateService,
      options.auditService
    )
  );
  apiRouter.use("/market-data", createQuoteRouter(
    options.authService,
    options.quoteService,
    options.auditService,
    options.idempotencyStore,
    options.quoteCoverageService,
    options.providerQuoteFetchService
  ));
  apiRouter.use("/assets", createPrivateQuoteRouter(
    options.authService,
    options.privateQuoteCsvService,
    options.auditService,
    options.idempotencyStore
  ));
  apiRouter.use("/portfolios", createValuationRouter(
    options.authService,
    options.portfolioValuationService,
    options.rebalanceService,
    options.benchmarkComparisonService
  ));
  apiRouter.use("/portfolios", createTradeRouter(
    options.authService,
    options.portfolioTradeService,
    options.taxReportService,
    options.auditService,
    options.idempotencyStore
  ));
  apiRouter.use(
    "/portfolios",
    createPortfolioRouter(
      options.authService,
      options.portfolioService,
      options.portfolioAnalysisService,
      options.portfolioReportService,
      options.auditService,
      options.idempotencyStore
    )
  );
  apiRouter.use("/users", createUserAdminRouter(
    options.authService,
    options.userAdminService,
    options.auditService
  ));

  app.use("/api/v1", apiRouter);
  app.use("/api", apiRouter);

  if (apiDocsEnabled) {
    app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));
  }

  app.use((request, response) => {
    sendApiError(request, response, 404, "ROUTE_NOT_FOUND", "Route not found.");
  });

  app.use((error: unknown, request: Request, response: Response, _next: NextFunction) => {
    logger.error(
      { requestId: request.requestId, error },
      "unhandled_request_error"
    );
    if (response.headersSent) {
      return;
    }
    sendApiError(request, response, 500, "INTERNAL_ERROR", "Internal server error.");
  });

  return app;
}
