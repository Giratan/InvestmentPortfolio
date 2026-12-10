import "dotenv/config";
import { createApp } from "../../src/presentation/app.js";
import { AuthService } from "../../src/application/auth/AuthService.js";
import { AuditService } from "../../src/application/audit/AuditService.js";
import { UserAdminService } from "../../src/application/users/UserAdminService.js";
import { PrismaAuditEventRepository } from "../../src/infrastructure/audit/PrismaAuditEventRepository.js";
import { Argon2PasswordHasher } from "../../src/infrastructure/auth/Argon2PasswordHasher.js";
import { PrismaAuthUserRepository } from "../../src/infrastructure/auth/PrismaAuthUserRepository.js";
import { PrismaSessionStore } from "../../src/infrastructure/auth/PrismaSessionStore.js";
import { createPrismaClient } from "../../src/infrastructure/database/prismaClient.js";
import { CatalogService } from "../../src/application/catalog/CatalogService.js";
import { BenchmarkRateService } from "../../src/application/benchmarkRates/BenchmarkRateService.js";
import type { OfficialBenchmarkRateProvider } from "../../src/application/ports/OfficialBenchmarkRateProvider.js";
import type { BenchmarkRateRepository } from "../../src/application/ports/BenchmarkRateRepository.js";
import type { AIProvider } from "../../src/application/ports/AIProvider.js";
import { PrismaCatalogRepository } from "../../src/infrastructure/catalog/PrismaCatalogRepository.js";
import { PrismaBenchmarkRateRepository } from "../../src/infrastructure/benchmarkRates/PrismaBenchmarkRateRepository.js";
import { HttpsOfficialBenchmarkRateProvider } from "../../src/infrastructure/benchmarkRates/HttpsOfficialBenchmarkRateProvider.js";
import { QuoteService } from "../../src/application/quotes/QuoteService.js";
import { QuoteCoverageService } from "../../src/application/quotes/QuoteCoverageService.js";
import { ProviderQuoteFetchService } from "../../src/application/marketData/ProviderQuoteFetchService.js";
import { PrivateQuoteCsvService } from "../../src/application/quotes/PrivateQuoteCsvService.js";
import { PrismaHistoricalQuoteRepository } from "../../src/infrastructure/quotes/PrismaHistoricalQuoteRepository.js";
import { PrismaPrivateHistoricalQuoteRepository } from "../../src/infrastructure/quotes/PrismaPrivateHistoricalQuoteRepository.js";
import { MarketDataProviderService } from "../../src/application/marketData/MarketDataProviderService.js";
import { HistoricalQuoteImportService } from "../../src/application/marketData/HistoricalQuoteImportService.js";
import type { MarketDataProvider } from "../../src/application/ports/MarketDataProvider.js";
import { JsonApiHistoricalMarketDataProvider } from "../../src/infrastructure/marketData/JsonApiHistoricalMarketDataProvider.js";
import { PrismaIdempotencyStore } from "../../src/infrastructure/idempotency/PrismaIdempotencyStore.js";
import { PrismaMarketDataProviderRepository } from "../../src/infrastructure/marketData/PrismaMarketDataProviderRepository.js";
import { DeterministicMarketDataMappingAssistant } from "../../src/infrastructure/marketData/DeterministicMarketDataMappingAssistant.js";
import { PortfolioService } from "../../src/application/portfolio/PortfolioService.js";
import { PrismaPortfolioRepository } from "../../src/infrastructure/portfolio/PrismaPortfolioRepository.js";
import { PortfolioAnalysisService } from "../../src/application/portfolio/PortfolioAnalysisService.js";
import { UserActivityInsightsService } from "../../src/application/activity/UserActivityInsightsService.js";
import { PrismaPortfolioAnalysisRepository } from "../../src/infrastructure/portfolio/PrismaPortfolioAnalysisRepository.js";
import { PortfolioReportService } from "../../src/application/portfolio/PortfolioReportService.js";
import { PrismaPortfolioReportRepository } from "../../src/infrastructure/portfolio/PrismaPortfolioReportRepository.js";
import { DocxPortfolioReportRenderer } from "../../src/infrastructure/portfolio/DocxPortfolioReportRenderer.js";
import { PdfPortfolioReportRenderer } from "../../src/infrastructure/portfolio/PdfPortfolioReportRenderer.js";
import { AccountService } from "../../src/application/accounts/AccountService.js";
import { CurrencyRateService } from "../../src/application/currencyRates/CurrencyRateService.js";
import { PrismaAccountRepository } from "../../src/infrastructure/accounts/PrismaAccountRepository.js";
import { PrismaCurrencyRateRepository } from "../../src/infrastructure/currencyRates/PrismaCurrencyRateRepository.js";
import { PortfolioTradeService } from "../../src/application/portfolio/PortfolioTradeService.js";
import { PrismaPortfolioTradeRepository } from "../../src/infrastructure/portfolio/PrismaPortfolioTradeRepository.js";
import { PortfolioValuationService } from "../../src/application/portfolio/PortfolioValuationService.js";
import { CorporateActionService } from "../../src/application/corporateActions/CorporateActionService.js";
import { PrismaCorporateActionRepository } from "../../src/infrastructure/corporateActions/PrismaCorporateActionRepository.js";
import { RebalanceService } from "../../src/application/portfolio/RebalanceService.js";
import { WatchlistService } from "../../src/application/watchlists/WatchlistService.js";
import { PrismaWatchlistRepository } from "../../src/infrastructure/watchlists/PrismaWatchlistRepository.js";
import { GoalService } from "../../src/application/goals/GoalService.js";
import { PrismaGoalRepository } from "../../src/infrastructure/goals/PrismaGoalRepository.js";
import { NotificationService } from "../../src/application/notifications/NotificationService.js";
import { PrismaNotificationRepository } from "../../src/infrastructure/notifications/PrismaNotificationRepository.js";
import { BenchmarkComparisonService } from "../../src/application/portfolio/BenchmarkComparisonService.js";
import { TaxReportService } from "../../src/application/portfolio/TaxReportService.js";

export async function createTestServer(
  benchmarkRateProvider: OfficialBenchmarkRateProvider =
    new HttpsOfficialBenchmarkRateProvider(),
  analysisBenchmarkRateRepository?: BenchmarkRateRepository,
  analysisAiProvider?: AIProvider,
  historicalMarketDataProvider?: MarketDataProvider
) {
  const prisma = createPrismaClient();
  await prisma.$connect();

  const sessionStore = new PrismaSessionStore(prisma);
  const authUserRepository = new PrismaAuthUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const authService = new AuthService(
    authUserRepository,
    passwordHasher
  );
  const historicalQuoteRepository = new PrismaHistoricalQuoteRepository(prisma);
  const privateHistoricalQuoteRepository = new PrismaPrivateHistoricalQuoteRepository(prisma);
  const portfolioRepository = new PrismaPortfolioRepository(prisma);
  const portfolioAnalysisRepository = new PrismaPortfolioAnalysisRepository(prisma);
  const benchmarkRateRepository = new PrismaBenchmarkRateRepository(prisma);
  const marketDataProviderRepository = new PrismaMarketDataProviderRepository(prisma);
  const catalogRepository = new PrismaCatalogRepository(prisma);
  const accountRepository = new PrismaAccountRepository(prisma);
  const currencyRateService = new CurrencyRateService(new PrismaCurrencyRateRepository(prisma));
  const corporateActionService = new CorporateActionService(
    new PrismaCorporateActionRepository(prisma),
    portfolioRepository,
    currencyRateService,
    catalogRepository
  );
  const portfolioValuationService = new PortfolioValuationService(
    portfolioRepository,
    historicalQuoteRepository,
    privateHistoricalQuoteRepository,
    currencyRateService
  );
  const app = createApp({
    authService,
    auditService: new AuditService(new PrismaAuditEventRepository(prisma)),
    accountService: new AccountService(
      accountRepository,
      new CurrencyRateService(new PrismaCurrencyRateRepository(prisma)),
      portfolioRepository
    ),
    currencyRateService,
    corporateActionService,
    benchmarkRateService: new BenchmarkRateService(
      benchmarkRateRepository,
      benchmarkRateProvider
    ),
    catalogService: new CatalogService(catalogRepository),
    marketDataProviderService: new MarketDataProviderService(
      marketDataProviderRepository,
      new DeterministicMarketDataMappingAssistant()
    ),
    historicalQuoteImportService: new HistoricalQuoteImportService(
      marketDataProviderRepository,
      historicalMarketDataProvider ?? new JsonApiHistoricalMarketDataProvider(),
      catalogRepository,
      historicalQuoteRepository
    ),
    portfolioAnalysisService: new PortfolioAnalysisService(
      portfolioRepository,
      historicalQuoteRepository,
      privateHistoricalQuoteRepository,
      portfolioAnalysisRepository,
      analysisBenchmarkRateRepository ?? benchmarkRateRepository,
      analysisAiProvider
    ),
    portfolioReportService: new PortfolioReportService(
      portfolioRepository,
      portfolioAnalysisRepository,
      new PrismaPortfolioReportRepository(prisma),
      new DocxPortfolioReportRenderer(),
      new PdfPortfolioReportRenderer()
    ),
    portfolioService: new PortfolioService(portfolioRepository),
    portfolioTradeService: new PortfolioTradeService(
      portfolioRepository,
      new PrismaPortfolioTradeRepository(prisma),
      new CurrencyRateService(new PrismaCurrencyRateRepository(prisma))
    ),
    taxReportService: new TaxReportService(
      portfolioRepository,
      new PrismaPortfolioTradeRepository(prisma),
      new PrismaCorporateActionRepository(prisma),
      accountRepository,
      new CurrencyRateService(new PrismaCurrencyRateRepository(prisma))
    ),
    portfolioValuationService,
    rebalanceService: new RebalanceService(portfolioRepository, portfolioValuationService),
    goalService: new GoalService(
      new PrismaGoalRepository(prisma),
      portfolioRepository,
      portfolioValuationService,
      corporateActionService
    ),
    notificationService: new NotificationService(
      new PrismaNotificationRepository(prisma),
      corporateActionService,
      portfolioRepository
    ),
    benchmarkComparisonService: new BenchmarkComparisonService(
      portfolioValuationService,
      new BenchmarkRateService(benchmarkRateRepository, benchmarkRateProvider)
    ),
    watchlistService: new WatchlistService(
      new PrismaWatchlistRepository(prisma),
      catalogRepository,
      historicalQuoteRepository,
      privateHistoricalQuoteRepository
    ),
    quoteService: new QuoteService(historicalQuoteRepository),
    quoteCoverageService: new QuoteCoverageService(
      catalogRepository,
      historicalQuoteRepository,
      privateHistoricalQuoteRepository
    ),
    providerQuoteFetchService: new ProviderQuoteFetchService(
      marketDataProviderRepository,
      historicalMarketDataProvider ?? new JsonApiHistoricalMarketDataProvider(),
      catalogRepository,
      historicalQuoteRepository
    ),
    privateQuoteCsvService: new PrivateQuoteCsvService(privateHistoricalQuoteRepository),
    userAdminService: new UserAdminService(authUserRepository, passwordHasher),
    userActivityInsightsService: new UserActivityInsightsService(
      portfolioRepository,
      portfolioAnalysisRepository,
      new PrismaAuditEventRepository(prisma),
      analysisAiProvider
    ),
    idempotencyStore: new PrismaIdempotencyStore(prisma),
    sessionSecret: "test-session-secret-that-is-long-enough",
    sessionStore,
    secureCookies: false,
    trustProxyHops: 0,
    readinessCheck: async () => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    }
  });
  const server = app.listen(0);
  const address = server.address();

  if (!address || typeof address === "string") {
    await prisma.$disconnect();
    throw new Error("Test HTTP server failed to bind to a port.");
  }

  return {
    prisma,
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      await prisma.$disconnect();
    }
  };
}
