export interface AuthUser {
  id: string
  email: string
  displayName: string
  role: 'INVESTOR' | 'ADMIN'
}

export interface Account {
  id: string
  userId: string
  currencyCode: string
  cashBalance: string
  createdAt: string
  updatedAt: string
}

export interface PaymentCard {
  id: string
  brand: string
  last4: string
  maskedPan: string
  isTest: boolean
  testBalance?: string
  status: 'ACTIVE' | 'BLOCKED'
  createdAt: string
}

export interface AccountTransaction {
  id: string
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'PORTFOLIO_INVEST' | 'PORTFOLIO_PAYOUT'
  status: string
  amount: string
  currencyCode: string
  description?: string
  createdAt: string
  completedAt?: string
}

export interface PortfolioPosition {
  id: string
  asset: {
    id: string
    ticker: string
    name: string
    isActive: boolean
    currency: { code: string }
  }
  quantity: string
  weight: string
  purchasePrice: string
  acquiredAt: string | null
}

export interface Portfolio {
  id: string
  name: string
  baseCurrency: { id: string; code: string; name: string }
  investedAmount: string
  positions: PortfolioPosition[]
  createdAt: string
  updatedAt: string
}

export interface ValuationPosition {
  positionId: string
  assetId: string
  ticker: string
  name: string
  quantity: string
  weight: string
  currencyCode: string
  latestPrice?: string
  latestTradeDate?: string
  marketValuePortfolioCurrency?: string
  costBasisPortfolioCurrency?: string
  unrealizedProfitLoss?: string
}

export interface PortfolioValuation {
  portfolioId: string
  name: string
  portfolioCurrencyCode: string
  investedAmount: string
  positions: ValuationPosition[]
  unpricedPositions: number
  totals: {
    marketValuePortfolioCurrency: string
    costBasisPortfolioCurrency: string
    unrealizedProfitLoss: string
    totalPortfolioValue: string
  }
}

export interface PortfolioTrade {
  id: string
  portfolioId: string
  assetId: string
  asset: { id: string; ticker: string; name: string }
  side: 'BUY' | 'SELL'
  quantity: string
  price: string
  fee: string
  currencyCode: string
  settledAmount: string
  realizedProfitLoss?: string
  portfolioCurrencyCode: string
  fxRate?: string
  fxRateDate?: string
  executedAt: string
  createdAt: string
}

export interface RebalanceSuggestion {
  positionId: string
  assetId: string
  ticker: string
  name: string
  currencyCode: string
  currentWeight: string
  targetWeight: string
  drift: string
  suggestedSide: 'BUY' | 'SELL' | 'HOLD'
  suggestedQuantity: string
  estimatedAmountPortfolioCurrency: string
}

export interface RebalancePlan {
  portfolioId: string
  portfolioCurrencyCode: string
  totalMarketValuePortfolioCurrency: string
  cashBalancePortfolioCurrency: string
  suggestions: RebalanceSuggestion[]
}

export interface BenchmarkComparison {
  portfolioId: string
  portfolioCurrencyCode: string
  investedAmount: string
  marketValuePortfolioCurrency?: string
  unrealizedReturnPercent?: string
  benchmark?: { code: string; annualRatePercent?: string; [key: string]: unknown }
}

export interface CatalogAsset {
  id: string
  ticker: string
  name: string
  isActive: boolean
  assetType: { id: string; name: string }
  currency: { id: string; code: string; name: string }
  sector: { id: string; name: string } | null
}

export interface CatalogCurrency {
  id: string
  code: string
  name: string
}

export interface Goal {
  id: string
  name: string
  type: 'PORTFOLIO_VALUE' | 'MONTHLY_INCOME'
  targetAmount: string
  targetDate?: string
  portfolioId?: string
  progress?: {
    currentAmount: string
    currencyCode: string
    percentComplete: string
    onTrack: boolean
  }
  createdAt: string
  updatedAt: string
}

export interface AppNotification {
  id: string
  type: string
  title: string
  body: string
  entityType?: string
  entityId?: string
  readAt?: string
  createdAt: string
}

export interface WatchlistItem {
  id: string
  assetId: string
  ticker: string
  name: string
  currencyCode: string
  note?: string
  latestPrice?: string
  latestPriceDate?: string
  createdAt: string
}

export interface Watchlist {
  id: string
  name: string
  items: WatchlistItem[]
  createdAt: string
  updatedAt: string
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown }
  requestId?: string
}

// ---- Admin ----

export interface AdminUser {
  id: string
  email: string
  displayName: string
  role: 'INVESTOR' | 'ADMIN'
  isActive: boolean
}

export interface AdminUserPage {
  items: AdminUser[]
  nextCursor: string | null
}

export interface AuditEvent {
  id: string
  userId: string | null
  action: string
  entityType: string
  entityId: string | null
  details: Record<string, unknown> | null
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
}

export interface AuditEventPage {
  items: AuditEvent[]
  nextCursor: string | null
}

export interface CatalogSector {
  id: string
  name: string
}

export interface AssetType {
  id: string
  name: string
}

export interface MarketDataSource {
  id: string
  code: string
  name: string
  endpointTemplate: string
  authType: 'NONE' | 'BEARER_TOKEN_ENV' | 'API_KEY_HEADER_ENV' | 'API_KEY_QUERY_ENV'
  credentialEnvKey: string | null
  credentialHeaderName: string | null
  priority: number
  pollIntervalSeconds: number
  mappingProfile: Record<string, unknown> | null
  isEnabled: boolean
  nextPollAt: string | null
  lastPolledAt: string | null
  lastSucceededAt: string | null
  lastErrorCode: string | null
  consecutiveFailures: number
}

export interface CurrencyRateRecord {
  id: string
  baseCurrencyCode: string
  quoteCurrencyCode: string
  rate: string
  rateDate: string
  source: string
  createdAt: string
}

export interface CurrencyRatePage {
  items: CurrencyRateRecord[]
}

export interface BenchmarkRateObservation {
  id: string
  currencyCode: 'RUB' | 'USD' | 'EUR'
  sourceCode: string
  effectiveDate: string
  annualRatePercent: string
  sourceUrl: string
  fetchedAt: string
}

export interface BenchmarkRatePage {
  items: BenchmarkRateObservation[]
}

export interface CorporateAction {
  id: string
  assetId: string
  asset?: { id: string; ticker: string; name: string }
  type: 'DIVIDEND' | 'SPLIT'
  amountPerShare?: string
  splitRatio?: string
  exDate: string
  payDate?: string
  source: string
  createdAt: string
}

export interface CorporateActionPage {
  items: CorporateAction[]
}
