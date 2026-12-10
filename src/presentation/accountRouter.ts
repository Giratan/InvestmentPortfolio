import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthService } from "../application/auth/AuthService.js";
import type { AuditService } from "../application/audit/AuditService.js";
import type { AccountService } from "../application/accounts/AccountService.js";
import type { IdempotencyStore } from "../application/ports/IdempotencyStore.js";
import {
  AccountAlreadyExistsError,
  AccountNotFoundError,
  CardBlockedError,
  CardDeclinedError,
  CardNotFoundError,
  DuplicatePaymentCardError,
  InsufficientAccountFundsError,
  InvalidAccountRequestError,
  InvalidCardPanError,
  LivePaymentsUnsupportedError,
  MissingExchangeRateError,
  PaymentCardLimitError,
  PortfolioNotFoundError
} from "../application/accounts/AccountErrors.js";
import { recordRequestAudit } from "./audit.js";
import { respondIdempotent } from "./idempotency.js";
import { sendApiError } from "./apiError.js";
import { requireAuthenticated } from "./authentication.js";

const currencyCodeSchema = z.string().trim().regex(/^[A-Za-z]{3}$/);
const amountSchema = z.string().regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/);
const idSchema = z.string().trim().min(1).max(191);

const createAccountSchema = z.object({
  currencyCode: currencyCodeSchema
}).strict();

const cardSchema = z.object({
  pan: z.string().trim().min(12).max(32),
  holderName: z.string().trim().min(1).max(191).optional()
}).strict();

const depositSchema = z.object({
  cardId: idSchema,
  amount: amountSchema
}).strict();

const withdrawalSchema = z.object({
  cardId: idSchema.optional(),
  amount: amountSchema
}).strict();

const transferSchema = z.object({
  portfolioId: idSchema,
  direction: z.enum(["TO_PORTFOLIO", "FROM_PORTFOLIO"]),
  amount: amountSchema
}).strict();

const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().trim().min(1).max(256).optional()
}).strict();

function respondWithAccountError(error: unknown, request: Request, response: Response): boolean {
  if (error instanceof InvalidAccountRequestError) {
    sendApiError(request, response, 400, "INVALID_ACCOUNT_REQUEST", error.message);
    return true;
  }
  if (error instanceof InvalidCardPanError) {
    sendApiError(request, response, 400, "INVALID_CARD_PAN", "The card number is invalid.");
    return true;
  }
  if (error instanceof AccountNotFoundError) {
    sendApiError(request, response, 404, "ACCOUNT_NOT_FOUND", "Account was not found.");
    return true;
  }
  if (error instanceof AccountAlreadyExistsError) {
    sendApiError(request, response, 409, "ACCOUNT_ALREADY_EXISTS", "The user already has an account.");
    return true;
  }
  if (error instanceof CardNotFoundError) {
    sendApiError(request, response, 404, "CARD_NOT_FOUND", "Payment card was not found.");
    return true;
  }
  if (error instanceof DuplicatePaymentCardError) {
    sendApiError(request, response, 409, "CARD_ALREADY_REGISTERED", "A payment card with this number is already registered.");
    return true;
  }
  if (error instanceof PaymentCardLimitError) {
    sendApiError(request, response, 422, "CARD_LIMIT_EXCEEDED", "The maximum number of payment cards has been reached.");
    return true;
  }
  if (error instanceof CardBlockedError) {
    sendApiError(request, response, 409, "CARD_BLOCKED", "The payment card is blocked.");
    return true;
  }
  if (error instanceof LivePaymentsUnsupportedError) {
    sendApiError(request, response, 422, "LIVE_PAYMENTS_UNSUPPORTED", "Live payment processing is not supported.");
    return true;
  }
  if (error instanceof CardDeclinedError) {
    sendApiError(request, response, 402, "CARD_DECLINED", "The payment card was declined.", {
      declineCode: error.declineCode
    });
    return true;
  }
  if (error instanceof InsufficientAccountFundsError) {
    sendApiError(request, response, 422, "INSUFFICIENT_FUNDS", "Insufficient account funds.");
    return true;
  }
  if (error instanceof PortfolioNotFoundError) {
    sendApiError(request, response, 404, "PORTFOLIO_NOT_FOUND", "Portfolio was not found.");
    return true;
  }
  if (error instanceof MissingExchangeRateError) {
    sendApiError(request, response, 422, "MISSING_EXCHANGE_RATE", "No exchange rate is available for this currency pair.");
    return true;
  }
  return false;
}

export function createAccountRouter(
  authService: AuthService,
  accountService: AccountService,
  auditService: AuditService,
  idempotencyStore: IdempotencyStore
): Router {
  const router = Router();
  router.use(requireAuthenticated(authService));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  const userIdOf = (request: Request): string => {
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      throw new Error("authenticated user missing");
    }
    return userId;
  };

  router.get("/", async (request, response) => {
    try {
      response.status(200).json({ account: await accountService.getAccount(userIdOf(request)) });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/", async (request, response) => {
    const parsed = createAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_ACCOUNT_CREATE", "Invalid account creation request.");
      return;
    }
    try {
      const account = await accountService.createAccount(userIdOf(request), parsed.data.currencyCode);
      await recordRequestAudit(auditService, request, {
        action: "ACCOUNT_CREATE",
        entityType: "Account",
        entityId: account.id,
        details: { currencyCode: account.currencyCode }
      });
      response.status(201).json({ account });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/statement/export", async (request, response) => {
    try {
      const csv = await accountService.exportStatementCsv(userIdOf(request));
      response.status(200)
        .setHeader("content-type", "text/csv; charset=utf-8")
        .setHeader("content-disposition", "attachment; filename=account-statement.csv")
        .send(csv);
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/statement", async (request, response) => {
    try {
      response.status(200).json(await accountService.getStatement(userIdOf(request)));
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/transactions", async (request, response) => {
    const query = pageQuerySchema.safeParse(request.query);
    if (!query.success) {
      sendApiError(request, response, 400, "INVALID_TRANSACTION_QUERY", "Invalid transaction query.");
      return;
    }
    try {
      response.status(200).json(await accountService.listTransactions(userIdOf(request), query.data));
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/ledger", async (request, response) => {
    const query = pageQuerySchema.safeParse(request.query);
    if (!query.success) {
      sendApiError(request, response, 400, "INVALID_LEDGER_QUERY", "Invalid ledger query.");
      return;
    }
    try {
      response.status(200).json({
        items: await accountService.listLedgerEntries(userIdOf(request), query.data)
      });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.get("/cards", async (request, response) => {
    try {
      response.status(200).json({ items: await accountService.listCards(userIdOf(request)) });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/cards", async (request, response) => {
    const parsed = cardSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_CARD", "Invalid card registration request.");
      return;
    }
    try {
      const card = await accountService.registerCard(userIdOf(request), parsed.data);
      await recordRequestAudit(auditService, request, {
        action: "CARD_REGISTER",
        entityType: "PaymentCard",
        entityId: card.id,
        details: { brand: card.brand, last4: card.last4, isTest: card.isTest }
      });
      response.status(201).json({ card });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.delete("/cards/:cardId", async (request, response) => {
    const cardId = idSchema.safeParse(request.params.cardId);
    if (!cardId.success) {
      sendApiError(request, response, 400, "INVALID_CARD_ID", "Invalid card identifier.");
      return;
    }
    try {
      const card = await accountService.blockCard(userIdOf(request), cardId.data);
      await recordRequestAudit(auditService, request, {
        action: "CARD_BLOCK",
        entityType: "PaymentCard",
        entityId: card.id,
        details: { last4: card.last4 }
      });
      response.status(200).json({ card });
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/deposits", async (request, response) => {
    const parsed = depositSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_DEPOSIT", "Invalid deposit request.");
      return;
    }
    const userId = userIdOf(request);
    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        "POST /accounts/deposits",
        async () => {
          const transaction = await accountService.deposit(userId, parsed.data);
          await recordRequestAudit(auditService, request, {
            action: "ACCOUNT_DEPOSIT",
            entityType: "AccountTransaction",
            entityId: transaction.id,
            details: { amount: transaction.amount, currencyCode: transaction.currencyCode }
          });
          return { status: 201, body: { transaction } };
        }
      );
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/withdrawals", async (request, response) => {
    const parsed = withdrawalSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_WITHDRAWAL", "Invalid withdrawal request.");
      return;
    }
    const userId = userIdOf(request);
    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        "POST /accounts/withdrawals",
        async () => {
          const transaction = await accountService.withdraw(userId, parsed.data);
          await recordRequestAudit(auditService, request, {
            action: "ACCOUNT_WITHDRAWAL",
            entityType: "AccountTransaction",
            entityId: transaction.id,
            details: { amount: transaction.amount, currencyCode: transaction.currencyCode }
          });
          return { status: 201, body: { transaction } };
        }
      );
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  router.post("/portfolio-transfers", async (request, response) => {
    const parsed = transferSchema.safeParse(request.body);
    if (!parsed.success) {
      sendApiError(request, response, 400, "INVALID_PORTFOLIO_TRANSFER", "Invalid portfolio transfer request.");
      return;
    }
    const userId = userIdOf(request);
    try {
      await respondIdempotent(
        idempotencyStore,
        request,
        response,
        "POST /accounts/portfolio-transfers",
        async () => {
          const transaction = parsed.data.direction === "TO_PORTFOLIO"
            ? await accountService.transferToPortfolio(userId, parsed.data)
            : await accountService.transferFromPortfolio(userId, parsed.data);
          await recordRequestAudit(auditService, request, {
            action: "PORTFOLIO_TRANSFER",
            entityType: "AccountTransaction",
            entityId: transaction.id,
            details: {
              direction: parsed.data.direction,
              portfolioId: parsed.data.portfolioId,
              amount: transaction.amount,
              currencyCode: transaction.currencyCode
            }
          });
          return { status: 201, body: { transaction } };
        }
      );
    } catch (error) {
      if (!respondWithAccountError(error, request, response)) {
        throw error;
      }
    }
  });

  return router;
}
