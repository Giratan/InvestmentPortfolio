import { createHash } from "node:crypto";
import type { AccountRepository, PaymentCardRecord } from "../ports/AccountRepository.js";
import type { CurrencyRateService } from "../currencyRates/CurrencyRateService.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import {
  isValidAmount,
  parseScaled,
  scaledCompare,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";
import {
  AccountAlreadyExistsError,
  AccountNotFoundError,
  CardBlockedError,
  CardDeclinedError,
  CardNotFoundError,
  DuplicatePaymentCardError,
  InvalidAccountRequestError,
  InvalidCardPanError,
  LivePaymentsUnsupportedError,
  MissingExchangeRateError,
  PaymentCardLimitError,
  PortfolioNotFoundError
} from "./AccountErrors.js";
import type {
  AccountStatement,
  AccountTransactionView,
  AccountView,
  CardRegistrationInput,
  DepositInput,
  FxSnapshot,
  LedgerEntryView,
  PaymentCardView,
  PortfolioTransferInput,
  TransactionPage,
  WithdrawalInput
} from "./AccountTypes.js";

const currencyCodePattern = /^[A-Z]{3}$/;
const maximumAmount = "1000000";
const maximumCardsPerUser = 10;
const maximumTransactionLimit = 200;
const minimumTransactionLimit = 1;

interface TestCardSpec {
  brand: string;
  testBalance: string | null;
}

const testCards: Readonly<Record<string, TestCardSpec>> = {
  "4242424242424242": { brand: "VISA", testBalance: "10000000" },
  "5555555555554444": { brand: "MASTERCARD", testBalance: "10000000" },
  "4000000000000002": { brand: "VISA", testBalance: null },
  "4000000000009995": { brand: "VISA", testBalance: "0" }
};

function normalizePan(pan: string): string {
  return pan.replace(/[\s-]/g, "");
}

function isLuhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = digits.charCodeAt(index) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

function detectBrand(digits: string): string {
  if (/^4/.test(digits)) {
    return "VISA";
  }
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) {
    return "MASTERCARD";
  }
  if (/^220[0-4]/.test(digits)) {
    return "MIR";
  }
  if (/^35/.test(digits)) {
    return "JCB";
  }
  if (/^3[47]/.test(digits)) {
    return "AMEX";
  }
  return "UNKNOWN";
}

function hashPan(digits: string): string {
  return createHash("sha256").update(digits).digest("hex");
}

function validateAmount(amount: string): bigint {
  if (!isValidAmount(amount) || parseScaled(amount) <= 0n || scaledCompare(parseScaled(amount), parseScaled(maximumAmount)) > 0) {
    throw new InvalidAccountRequestError("Amount is out of range.");
  }
  return parseScaled(amount);
}

function toCardView(card: PaymentCardRecord): PaymentCardView {
  return {
    id: card.id,
    brand: card.brand,
    last4: card.last4,
    maskedPan: card.maskedPan,
    isTest: card.isTest,
    testBalance: card.testBalance ?? undefined,
    status: card.status,
    createdAt: card.createdAt
  };
}

export class AccountService {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly currencyRateService: CurrencyRateService,
    private readonly portfolioRepository: PortfolioRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async createAccount(userId: string, currencyCodeInput: string): Promise<AccountView> {
    const currencyCode = currencyCodeInput.trim().toUpperCase();
    if (!currencyCodePattern.test(currencyCode)) {
      throw new InvalidAccountRequestError("Currency code must be a three-letter ISO code.");
    }
    const existing = await this.accountRepository.findByUserId(userId);
    if (existing) {
      throw new AccountAlreadyExistsError();
    }
    return this.accountRepository.create(userId, currencyCode);
  }

  async getAccount(userId: string): Promise<AccountView> {
    const account = await this.accountRepository.findByUserId(userId);
    if (!account) {
      throw new AccountNotFoundError();
    }
    return account;
  }

  async getStatement(userId: string): Promise<AccountStatement> {
    const account = await this.getAccount(userId);
    const page = await this.accountRepository.listTransactions(account.id, {
      limit: maximumTransactionLimit
    });
    return { account, transactions: page.items };
  }

  async listTransactions(userId: string, options: {
    limit?: number;
    cursor?: string;
  }): Promise<TransactionPage> {
    const account = await this.getAccount(userId);
    const limit = options.limit ?? 50;
    if (!Number.isInteger(limit) || limit < minimumTransactionLimit || limit > maximumTransactionLimit) {
      throw new InvalidAccountRequestError("Invalid transaction limit.");
    }
    return this.accountRepository.listTransactions(account.id, {
      limit,
      cursor: options.cursor
    });
  }

  async exportStatementCsv(userId: string): Promise<string> {
    const account = await this.getAccount(userId);
    const header = [
      "id", "type", "status", "amount", "currencyCode", "portfolioId",
      "paymentCardId", "fxAmount", "fxCurrencyCode", "fxRate", "fxRateDate",
      "fxSource", "fxDirection", "description", "createdAt", "completedAt"
    ];
    const lines = [header.join(",")];
    let cursor: string | undefined;
    let exported = 0;
    const maximumExport = 5_000;
    do {
      const page = await this.accountRepository.listTransactions(account.id, {
        limit: maximumTransactionLimit,
        cursor
      });
      for (const transaction of page.items) {
        const cells = [
          transaction.id,
          transaction.type,
          transaction.status,
          transaction.amount,
          transaction.currencyCode,
          transaction.portfolioId ?? "",
          transaction.paymentCardId ?? "",
          transaction.fx?.amount ?? "",
          transaction.fx?.currencyCode ?? "",
          transaction.fx?.rate ?? "",
          transaction.fx?.rateDate ?? "",
          transaction.fx?.source ?? "",
          transaction.fx?.direction ?? "",
          transaction.description ?? "",
          transaction.createdAt,
          transaction.completedAt ?? ""
        ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
        lines.push(cells.join(","));
        exported += 1;
        if (exported >= maximumExport) {
          break;
        }
      }
      cursor = page.nextCursor;
    } while (cursor && exported < maximumExport);
    return `${lines.join("\r\n")}\r\n`;
  }

  async listLedgerEntries(userId: string, options: {
    limit?: number;
    cursor?: string;
  }): Promise<readonly LedgerEntryView[]> {
    const account = await this.getAccount(userId);
    const limit = options.limit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new InvalidAccountRequestError("Invalid ledger limit.");
    }
    return this.accountRepository.listLedgerEntries(account.id, { limit, cursor: options.cursor });
  }

  async registerCard(userId: string, input: CardRegistrationInput): Promise<PaymentCardView> {
    const digits = normalizePan(input.pan ?? "");
    if (!/^\d{13,19}$/.test(digits) || !isLuhnValid(digits)) {
      throw new InvalidCardPanError();
    }
    const spec = testCards[digits];
    const brand = spec?.brand ?? detectBrand(digits);
    const last4 = digits.slice(-4);
    const panHash = hashPan(digits);
    const [cardCount, duplicate] = await Promise.all([
      this.accountRepository.countPaymentCards(userId),
      this.accountRepository.findActivePaymentCardByPanHash(userId, panHash)
    ]);
    if (duplicate) {
      throw new DuplicatePaymentCardError();
    }
    if (cardCount >= maximumCardsPerUser) {
      throw new PaymentCardLimitError();
    }
    const card = await this.accountRepository.createPaymentCard({
      userId,
      brand,
      last4,
      maskedPan: `**** **** **** ${last4}`,
      panHash,
      isTest: spec !== undefined,
      testBalance: spec?.testBalance ?? undefined
    });
    return toCardView(card);
  }

  async listCards(userId: string): Promise<readonly PaymentCardView[]> {
    const cards = await this.accountRepository.listPaymentCards(userId);
    return cards.map(toCardView);
  }

  async blockCard(userId: string, cardId: string): Promise<PaymentCardView> {
    const card = await this.requireOwnedCard(userId, cardId);
    await this.accountRepository.setPaymentCardStatus(card.id, "BLOCKED");
    return { ...toCardView(card), status: "BLOCKED" };
  }

  async deposit(userId: string, input: DepositInput): Promise<AccountTransactionView> {
    const account = await this.getAccount(userId);
    const amountScaled = validateAmount(input.amount);
    const card = await this.requireOwnedCard(userId, input.cardId);
    if (card.status !== "ACTIVE") {
      throw new CardBlockedError();
    }
    if (!card.isTest) {
      throw new LivePaymentsUnsupportedError();
    }
    this.simulateCardAuthorization(card, amountScaled);
    return this.accountRepository.applyOperation({
      accountId: account.id,
      type: "DEPOSIT",
      amount: input.amount,
      currencyCode: account.currencyCode,
      balanceDirection: "CREDIT",
      paymentCardId: card.id,
      cardTestDebit: input.amount,
      description: `Card deposit from ${card.maskedPan}`
    });
  }

  async withdraw(userId: string, input: WithdrawalInput): Promise<AccountTransactionView> {
    const account = await this.getAccount(userId);
    validateAmount(input.amount);
    let card: PaymentCardRecord | undefined;
    if (input.cardId !== undefined) {
      card = await this.requireOwnedCard(userId, input.cardId);
      if (card.status !== "ACTIVE") {
        throw new CardBlockedError();
      }
      if (!card.isTest) {
        throw new LivePaymentsUnsupportedError();
      }
    }
    return this.accountRepository.applyOperation({
      accountId: account.id,
      type: "WITHDRAWAL",
      amount: input.amount,
      currencyCode: account.currencyCode,
      balanceDirection: "DEBIT",
      paymentCardId: card?.id,
      cardTestCredit: input.amount,
      description: card ? `Card withdrawal to ${card.maskedPan}` : "Account withdrawal"
    });
  }

  async transferToPortfolio(userId: string, input: PortfolioTransferInput): Promise<AccountTransactionView> {
    return this.transfer(userId, input);
  }

  async transferFromPortfolio(userId: string, input: PortfolioTransferInput): Promise<AccountTransactionView> {
    return this.transfer(userId, input);
  }

  private async transfer(userId: string, input: PortfolioTransferInput): Promise<AccountTransactionView> {
    const account = await this.getAccount(userId);
    const amountScaled = validateAmount(input.amount);
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, input.portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    const toPortfolio = input.direction === "TO_PORTFOLIO";
    const investedCurrencyCode = portfolio.baseCurrency.code;
    const fx = await this.resolveConversion(account.currencyCode, investedCurrencyCode, amountScaled);

    const investedDelta = fx
      ? scaledToString(scaledMul(amountScaled, parseScaled(fx.rate)))
      : input.amount;

    const fxSnapshot: FxSnapshot | undefined = fx && account.currencyCode !== investedCurrencyCode
      ? {
          amount: investedDelta,
          currencyCode: investedCurrencyCode,
          rate: fx.rate,
          rateDate: fx.rateDate,
          source: fx.source,
          direction: fx.direction
        }
      : undefined;

    return this.accountRepository.applyOperation({
      accountId: account.id,
      type: toPortfolio ? "PORTFOLIO_INVEST" : "PORTFOLIO_PAYOUT",
      amount: input.amount,
      currencyCode: account.currencyCode,
      balanceDirection: toPortfolio ? "DEBIT" : "CREDIT",
      portfolioId: portfolio.id,
      investedMovement: {
        amount: investedDelta,
        currencyCode: investedCurrencyCode
      },
      fx: fxSnapshot
        ? {
            amount: fxSnapshot.amount,
            currencyCode: fxSnapshot.currencyCode,
            rate: fxSnapshot.rate,
            rateDate: fxSnapshot.rateDate,
            source: fxSnapshot.source,
            direction: fxSnapshot.direction
          }
        : undefined,
      description: toPortfolio
        ? `Transfer to portfolio ${portfolio.name}`
        : `Payout from portfolio ${portfolio.name}`
    });
  }

  private async resolveConversion(
    fromCode: string,
    toCode: string,
    _amountScaled: bigint
  ): Promise<{ rate: string; rateDate: string; source: string; direction: "DIRECT" | "INVERSE" } | null> {
    if (fromCode === toCode) {
      return null;
    }
    const today = this.now().toISOString().slice(0, 10);
    const resolved = await this.currencyRateService.resolveRate(fromCode, toCode, today);
    if (!resolved) {
      throw new MissingExchangeRateError();
    }
    return resolved;
  }

  private simulateCardAuthorization(card: PaymentCardRecord, amountScaled: bigint): void {
    if (card.testBalance === null || card.testBalance === undefined) {
      throw new CardDeclinedError("CARD_DECLINED");
    }
    const balanceScaled = parseScaled(card.testBalance);
    if (scaledCompare(balanceScaled, amountScaled) < 0) {
      throw new CardDeclinedError("INSUFFICIENT_FUNDS");
    }
  }

  private async requireOwnedCard(userId: string, cardId: string): Promise<PaymentCardRecord> {
    const card = await this.accountRepository.findPaymentCard(cardId);
    if (!card || card.userId !== userId) {
      throw new CardNotFoundError();
    }
    return card;
  }
}
