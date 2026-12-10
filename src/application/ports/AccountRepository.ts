import type {
  AccountView,
  AccountTransactionView,
  LedgerEntryView,
  PaymentCardStatus,
  PaymentCardView,
  TransactionPage
} from "../accounts/AccountTypes.js";

export interface PaymentCardRecord extends Omit<PaymentCardView, "testBalance"> {
  userId: string;
  panHash: string;
  testBalance: string | null;
}

export type AccountRecord = AccountView;

export interface ApplyAccountOperationInput {
  accountId: string;
  type: "DEPOSIT" | "WITHDRAWAL" | "PORTFOLIO_INVEST" | "PORTFOLIO_PAYOUT";
  amount: string;
  currencyCode: string;
  balanceDirection: "CREDIT" | "DEBIT";
  paymentCardId?: string;
  portfolioId?: string;
  investedMovement?: { amount: string; currencyCode: string };
  cardTestDebit?: string;
  cardTestCredit?: string;
  fx?: {
    amount: string;
    currencyCode: string;
    rate: string;
    rateDate: string;
    source: string;
    direction: "DIRECT" | "INVERSE";
  };
  description?: string;
}

export interface AccountRepository {
  findByUserId(userId: string): Promise<AccountRecord | null>;
  create(userId: string, currencyCode: string): Promise<AccountRecord>;
  listPaymentCards(userId: string): Promise<readonly PaymentCardRecord[]>;
  countPaymentCards(userId: string): Promise<number>;
  findPaymentCard(cardId: string): Promise<PaymentCardRecord | null>;
  findActivePaymentCardByPanHash(userId: string, panHash: string): Promise<PaymentCardRecord | null>;
  createPaymentCard(input: {
    userId: string;
    brand: string;
    last4: string;
    maskedPan: string;
    panHash: string;
    isTest: boolean;
    testBalance?: string;
  }): Promise<PaymentCardRecord>;
  setPaymentCardStatus(cardId: string, status: PaymentCardStatus): Promise<void>;
  applyOperation(input: ApplyAccountOperationInput): Promise<AccountTransactionView>;
  listTransactions(accountId: string, options: {
    limit: number;
    cursor?: string;
  }): Promise<TransactionPage>;
  listLedgerEntries(accountId: string, options: {
    limit: number;
    cursor?: string;
  }): Promise<readonly LedgerEntryView[]>;
}
