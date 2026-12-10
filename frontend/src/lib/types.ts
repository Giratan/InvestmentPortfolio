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

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown }
  requestId?: string
}
