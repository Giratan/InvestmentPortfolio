export type AccountTransactionType =
  | "DEPOSIT"
  | "WITHDRAWAL"
  | "PORTFOLIO_INVEST"
  | "PORTFOLIO_PAYOUT";

export type AccountTransactionStatus =
  | "PENDING"
  | "COMPLETED"
  | "FAILED"
  | "REVERSED";

export type PaymentCardStatus = "ACTIVE" | "BLOCKED";

export type LedgerDirection = "DEBIT" | "CREDIT";

export interface AccountView {
  id: string;
  userId: string;
  currencyCode: string;
  cashBalance: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentCardView {
  id: string;
  brand: string;
  last4: string;
  maskedPan: string;
  isTest: boolean;
  testBalance?: string;
  status: PaymentCardStatus;
  createdAt: string;
}

export interface FxSnapshot {
  amount: string;
  currencyCode: string;
  rate: string;
  rateDate: string;
  source: string;
  direction: "DIRECT" | "INVERSE";
}

export interface AccountTransactionView {
  id: string;
  type: AccountTransactionType;
  status: AccountTransactionStatus;
  amount: string;
  currencyCode: string;
  portfolioId?: string;
  paymentCardId?: string;
  fx?: FxSnapshot;
  description?: string;
  createdAt: string;
  completedAt?: string;
}

export interface LedgerEntryView {
  id: string;
  transactionId: string;
  direction: LedgerDirection;
  amount: string;
  currencyCode: string;
  memo?: string;
  createdAt: string;
}

export interface AccountStatement {
  account: AccountView;
  transactions: readonly AccountTransactionView[];
}

export interface CardRegistrationInput {
  pan: string;
  holderName?: string;
}

export interface DepositInput {
  cardId: string;
  amount: string;
}

export interface WithdrawalInput {
  cardId?: string;
  amount: string;
}

export type PortfolioTransferDirection = "TO_PORTFOLIO" | "FROM_PORTFOLIO";

export interface PortfolioTransferInput {
  portfolioId: string;
  direction: PortfolioTransferDirection;
  amount: string;
}

export interface TransactionPage {
  items: readonly AccountTransactionView[];
  nextCursor?: string;
}
