import "dotenv/config";
import { createAIProvider } from "./infrastructure/ai/createAIProvider.js";
import { loadServerEnv } from "./infrastructure/config/env.js";
import { logger } from "./infrastructure/logging/logger.js";
import { createApp } from "./presentation/app.js";
import { createPrismaClient } from "./infrastructure/database/prismaClient.js";
import { AuthService } from "./application/auth/AuthService.js";
import { AuditService } from "./application/audit/AuditService.js";
import { UserAdminService } from "./application/users/UserAdminService.js";
import { PrismaAuditEventRepository } from "./infrastructure/audit/PrismaAuditEventRepository.js";
import { Argon2PasswordHasher } from "./infrastructure/auth/Argon2PasswordHasher.js";
import { PrismaAuthUserRepository } from "./infrastructure/auth/PrismaAuthUserRepository.js";
import { PrismaSessionStore } from "./infrastructure/auth/PrismaSessionStore.js";
import { getSessionSecret } from "./infrastructure/auth/sessionSecret.js";
import { CatalogService } from "./application/catalog/CatalogService.js";
import { BenchmarkRateService } from "./application/benchmarkRates/BenchmarkRateService.js";
import { PrismaCatalogRepository } from "./infrastructure/catalog/PrismaCatalogRepository.js";
import { PrismaBenchmarkRateRepository } from "./infrastructure/benchmarkRates/PrismaBenchmarkRateRepository.js";
import { HttpsOfficialBenchmarkRateProvider } from "./infrastructure/benchmarkRates/HttpsOfficialBenchmarkRateProvider.js";
import { QuoteService } from "./application/quotes/QuoteService.js";
import { QuoteCoverageService } from "./application/quotes/QuoteCoverageService.js";
import { ProviderQuoteFetchService } from "./application/marketData/ProviderQuoteFetchService.js";
import { PrivateQuoteCsvService } from "./application/quotes/PrivateQuoteCsvService.js";
import { PrismaHistoricalQuoteRepository } from "./infrastructure/quotes/PrismaHistoricalQuoteRepository.js";
import { PrismaPrivateHistoricalQuoteRepository } from "./infrastructure/quotes/PrismaPrivateHistoricalQuoteRepository.js";
import { MarketDataProviderService } from "./application/marketData/MarketDataProviderService.js";
import { PrismaMarketDataProviderRepository } from "./infrastructure/marketData/PrismaMarketDataProviderRepository.js";
import { createMarketDataMappingAssistant } from "./infrastructure/marketData/createMarketDataMappingAssistant.js";
import { MarketDataPollingService } from "./application/marketData/MarketDataPollingService.js";
import { HistoricalQuoteImportService } from "./application/marketData/HistoricalQuoteImportService.js";
import { MarketDataPollingWorker } from "./application/marketData/MarketDataPollingWorker.js";
import { HttpsRealtimeMarketDataFetcher } from "./infrastructure/marketData/HttpsRealtimeMarketDataFetcher.js";
import { JsonApiHistoricalMarketDataProvider } from "./infrastructure/marketData/JsonApiHistoricalMarketDataProvider.js";
import { PrismaIdempotencyStore } from "./infrastructure/idempotency/PrismaIdempotencyStore.js";
import { PrismaMarketDataPollingRepository } from "./infrastructure/marketData/PrismaMarketDataPollingRepository.js";
import { PortfolioService } from "./application/portfolio/PortfolioService.js";
import { PortfolioTradeService } from "./application/portfolio/PortfolioTradeService.js";
import { PortfolioValuationService } from "./application/portfolio/PortfolioValuationService.js";
import { RebalanceService } from "./application/portfolio/RebalanceService.js";
import { WatchlistService } from "./application/watchlists/WatchlistService.js";
import { PrismaWatchlistRepository } from "./infrastructure/watchlists/PrismaWatchlistRepository.js";
import { GoalService } from "./application/goals/GoalService.js";
import { PrismaGoalRepository } from "./infrastructure/goals/PrismaGoalRepository.js";
import { NotificationService } from "./application/notifications/NotificationService.js";
import { PrismaNotificationRepository } from "./infrastructure/notifications/PrismaNotificationRepository.js";
import { BenchmarkComparisonService } from "./application/portfolio/BenchmarkComparisonService.js";
import { TaxReportService } from "./application/portfolio/TaxReportService.js";
import { PrismaPortfolioTradeRepository } from "./infrastructure/portfolio/PrismaPortfolioTradeRepository.js";
import { AccountService } from "./application/accounts/AccountService.js";
import { CurrencyRateService } from "./application/currencyRates/CurrencyRateService.js";
import { PrismaAccountRepository } from "./infrastructure/accounts/PrismaAccountRepository.js";
import { PrismaCurrencyRateRepository } from "./infrastructure/currencyRates/PrismaCurrencyRateRepository.js";
import { CbrCurrencyRateProvider } from "./infrastructure/currencyRates/CbrCurrencyRateProvider.js";
import { CorporateActionService } from "./application/corporateActions/CorporateActionService.js";
import { PrismaCorporateActionRepository } from "./infrastructure/corporateActions/PrismaCorporateActionRepository.js";
import { PrismaPortfolioRepository } from "./infrastructure/portfolio/PrismaPortfolioRepository.js";
import { PortfolioAnalysisService } from "./application/portfolio/PortfolioAnalysisService.js";
import { PrismaPortfolioAnalysisRepository } from "./infrastructure/portfolio/PrismaPortfolioAnalysisRepository.js";
import { PortfolioReportService } from "./application/portfolio/PortfolioReportService.js";
import { UserActivityInsightsService } from "./application/activity/UserActivityInsightsService.js";
import { PrismaPortfolioReportRepository } from "./infrastructure/portfolio/PrismaPortfolioReportRepository.js";
import { DocxPortfolioReportRenderer } from "./infrastructure/portfolio/DocxPortfolioReportRenderer.js";
import { PdfPortfolioReportRenderer } from "./infrastructure/portfolio/PdfPortfolioReportRenderer.js";

const env = loadServerEnv();
const port = env.PORT;

async function startServer(): Promise<void> {
  const sessionSecret = getSessionSecret();
  const secureCookies = env.NODE_ENV === "production";
  const prisma = createPrismaClient();
  const sessionStore = new PrismaSessionStore(prisma);
  sessionStore.on("error", (error: unknown) => {
    logger.error({ error }, "session store operation failed");
  });
  const authService = new AuthService(
    new PrismaAuthUserRepository(prisma),
    new Argon2PasswordHasher()
  );
  const auditService = new AuditService(
    new PrismaAuditEventRepository(prisma),
    (error) => logger.error({ error }, "audit event recording failed")
  );
  const authUserRepository = new PrismaAuthUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const userAdminService = new UserAdminService(authUserRepository, passwordHasher);
  const catalogRepository = new PrismaCatalogRepository(prisma);
  const catalogService = new CatalogService(catalogRepository);
  const benchmarkRateService = new BenchmarkRateService(
    new PrismaBenchmarkRateRepository(prisma),
    new HttpsOfficialBenchmarkRateProvider()
  );
  const historicalQuoteRepository = new PrismaHistoricalQuoteRepository(prisma);
  const privateHistoricalQuoteRepository = new PrismaPrivateHistoricalQuoteRepository(prisma);
  const benchmarkRateRepository = new PrismaBenchmarkRateRepository(prisma);
  const portfolioRepository = new PrismaPortfolioRepository(prisma);
  const portfolioAnalysisRepository = new PrismaPortfolioAnalysisRepository(prisma);
  const quoteService = new QuoteService(historicalQuoteRepository);
  const privateQuoteCsvService = new PrivateQuoteCsvService(
    privateHistoricalQuoteRepository
  );
  const portfolioService = new PortfolioService(portfolioRepository);
  const currencyRateRepository = new PrismaCurrencyRateRepository(prisma);
  const currencyRateService = new CurrencyRateService(
    currencyRateRepository,
    () => new Date(),
    new CbrCurrencyRateProvider()
  );
  const accountRepository = new PrismaAccountRepository(prisma);
  const accountService = new AccountService(
    accountRepository,
    currencyRateService,
    portfolioRepository
  );
  const portfolioTradeService = new PortfolioTradeService(
    portfolioRepository,
    new PrismaPortfolioTradeRepository(prisma),
    currencyRateService
  );
  const taxReportService = new TaxReportService(
    portfolioRepository,
    new PrismaPortfolioTradeRepository(prisma),
    new PrismaCorporateActionRepository(prisma),
    accountRepository,
    currencyRateService
  );
  const portfolioValuationService = new PortfolioValuationService(
    portfolioRepository,
    historicalQuoteRepository,
    privateHistoricalQuoteRepository,
    currencyRateService
  );
  const rebalanceService = new RebalanceService(portfolioRepository, portfolioValuationService);
  const watchlistService = new WatchlistService(
    new PrismaWatchlistRepository(prisma),
    catalogRepository,
    historicalQuoteRepository,
    privateHistoricalQuoteRepository
  );
  const corporateActionService = new CorporateActionService(
    new PrismaCorporateActionRepository(prisma),
    portfolioRepository,
    currencyRateService,
    catalogRepository
  );
  const goalService = new GoalService(
    new PrismaGoalRepository(prisma),
    portfolioRepository,
    portfolioValuationService,
    corporateActionService
  );
  const notificationService = new NotificationService(
    new PrismaNotificationRepository(prisma),
    corporateActionService,
    portfolioRepository
  );
  const benchmarkComparisonService = new BenchmarkComparisonService(
    portfolioValuationService,
    benchmarkRateService
  );
  const aiProvider = env.AI_PROVIDER === "ollama" ? createAIProvider() : undefined;
  const portfolioAnalysisService = new PortfolioAnalysisService(
    portfolioRepository,
    historicalQuoteRepository,
    privateHistoricalQuoteRepository,
    portfolioAnalysisRepository,
    benchmarkRateRepository,
    aiProvider
  );
  const userActivityInsightsService = new UserActivityInsightsService(
    portfolioRepository,
    portfolioAnalysisRepository,
    new PrismaAuditEventRepository(prisma),
    aiProvider
  );
  const portfolioReportService = new PortfolioReportService(
    portfolioRepository,
    portfolioAnalysisRepository,
    new PrismaPortfolioReportRepository(prisma),
    new DocxPortfolioReportRenderer(),
    new PdfPortfolioReportRenderer()
  );
  const marketDataProviderRepository = new PrismaMarketDataProviderRepository(prisma);
  const providerQuoteFetchService = new ProviderQuoteFetchService(
    marketDataProviderRepository,
    new JsonApiHistoricalMarketDataProvider(),
    new PrismaCatalogRepository(prisma),
    historicalQuoteRepository
  );
  const quoteCoverageService = new QuoteCoverageService(
    new PrismaCatalogRepository(prisma),
    historicalQuoteRepository,
    privateHistoricalQuoteRepository
  );
  const marketDataProviderService = new MarketDataProviderService(
    marketDataProviderRepository,
    createMarketDataMappingAssistant()
  );
  const historicalQuoteImportService = new HistoricalQuoteImportService(
    marketDataProviderRepository,
    new JsonApiHistoricalMarketDataProvider(),
    new PrismaCatalogRepository(prisma),
    historicalQuoteRepository
  );
  const marketDataPollingWorker = new MarketDataPollingWorker(
    new MarketDataPollingService(
      new PrismaMarketDataPollingRepository(prisma),
      new HttpsRealtimeMarketDataFetcher()
    ),
    (error) => logger.error({ error }, "scheduled market data polling failed")
  );
  const app = createApp({
    authService,
    auditService,
    accountService,
    currencyRateService,
    corporateActionService,
    benchmarkRateService,
    catalogService,
    marketDataProviderService,
    historicalQuoteImportService,
    portfolioAnalysisService,
    portfolioReportService,
    portfolioService,
    portfolioTradeService,
    taxReportService,
    portfolioValuationService,
    rebalanceService,
    watchlistService,
    goalService,
    notificationService,
    benchmarkComparisonService,
    quoteService,
    quoteCoverageService,
    providerQuoteFetchService,
    privateQuoteCsvService,
    userAdminService,
    userActivityInsightsService,
    idempotencyStore: new PrismaIdempotencyStore(prisma),
    sessionSecret,
    sessionStore,
    secureCookies,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    apiDocsEnabled:
      env.NODE_ENV !== "production" || env.API_DOCS_ENABLED === "true",
    readinessCheck: async () => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    }
  });

  try {
    await prisma.$connect();
    await sessionStore.pruneExpired();
  } catch (error) {
    try {
      await prisma.$disconnect();
    } catch (disconnectError: unknown) {
      logger.error({ error: disconnectError }, "Prisma client cleanup failed after startup error.");
    }

    throw error;
  }

  const server = app.listen(port, () => {
    logger.info({ port }, "Investment Portfolio API listening");
    marketDataPollingWorker.start();
  });
  const sessionPruneInterval = setInterval(() => {
    void sessionStore.pruneExpired().catch((error: unknown) => {
      logger.error({ error }, "Expired session cleanup failed.");
    });
  }, 60 * 60 * 1000);
  sessionPruneInterval.unref();

  let isShuttingDown = false;
  const shutdown = (): void => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    clearInterval(sessionPruneInterval);

    void marketDataPollingWorker.stop().catch((error: unknown) => {
      logger.error({ error }, "Market data polling worker shutdown failed.");
      process.exitCode = 1;
    }).then(() => {
      server.close((error) => {
        if (error) {
          logger.error({ error }, "HTTP server shutdown failed.");
          process.exitCode = 1;
        }

        void prisma.$disconnect().catch((disconnectError: unknown) => {
          logger.error({ error: disconnectError }, "Prisma client shutdown failed.");
          process.exitCode = 1;
        });
      });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void startServer().catch((error: unknown) => {
  logger.error({ error }, "Investment Portfolio API startup failed.");
  process.exitCode = 1;
});
