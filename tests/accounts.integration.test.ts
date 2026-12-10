import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import { createTestServer } from "./helpers/testServer.js";

function sessionCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert(cookie, "Expected the server to set a session cookie.");
  return cookie;
}

async function login(
  baseUrl: string,
  email: string,
  password: string
): Promise<{ cookie: string; csrfToken: string }> {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf-token`);
  assert.equal(csrfResponse.status, 200);
  const guestCookie = sessionCookie(csrfResponse);
  const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: guestCookie,
      "x-csrf-token": csrfToken
    },
    body: JSON.stringify({ email, password })
  });
  assert.equal(loginResponse.status, 200);
  const body = await loginResponse.json() as { csrfToken: string };
  return { cookie: sessionCookie(loginResponse), csrfToken: body.csrfToken };
}

function headers(session: { cookie: string; csrfToken: string }) {
  return {
    "content-type": "application/json",
    cookie: session.cookie,
    "x-csrf-token": session.csrfToken
  };
}

async function createUser(
  server: Awaited<ReturnType<typeof createTestServer>>,
  suffix: string,
  password: string,
  role: UserRoleName
) {
  const passwordHash = await new Argon2PasswordHasher().hash(password);
  return server.prisma.user.create({
    data: {
      email: `accounts-${role.toLowerCase()}-${suffix}@example.test`,
      displayName: `Accounts ${role}`,
      passwordHash,
      role: { connect: { name: role } }
    },
    select: { id: true, email: true }
  });
}

test("accounts support test-card deposits, withdrawals and FX portfolio transfers", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Accounts-test-password-123";
  const userIds: string[] = [];
  let portfolioId: string | undefined;

  try {
    await testServer.prisma.currencyRate.deleteMany({});
    const investor = await createUser(testServer, suffix, password, UserRoleName.INVESTOR);
    const admin = await createUser(testServer, suffix, password, UserRoleName.ADMIN);
    userIds.push(investor.id, admin.id);

    const investorSession = await login(testServer.url, investor.email, password);
    const adminSession = await login(testServer.url, admin.email, password);
    const investorHeaders = headers(investorSession);
    const adminHeaders = headers(adminSession);

    const unauthenticated = await fetch(`${testServer.url}/api/accounts`);
    assert.equal(unauthenticated.status, 401);

    const missingAccount = await fetch(`${testServer.url}/api/accounts`, {
      headers: investorHeaders
    });
    assert.equal(missingAccount.status, 404);

    const createAccount = await fetch(`${testServer.url}/api/accounts`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ currencyCode: "usd" })
    });
    assert.equal(createAccount.status, 201);
    const { account } = await createAccount.json() as {
      account: { id: string; currencyCode: string; cashBalance: string };
    };
    assert.equal(account.currencyCode, "USD");
    assert.equal(account.cashBalance, "0");

    const duplicateAccount = await fetch(`${testServer.url}/api/accounts`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ currencyCode: "EUR" })
    });
    assert.equal(duplicateAccount.status, 409);

    const registerCard = await fetch(`${testServer.url}/api/accounts/cards`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ pan: "4242 4242 4242 4242", holderName: "Test Holder" })
    });
    assert.equal(registerCard.status, 201);
    const { card } = await registerCard.json() as {
      card: { id: string; brand: string; last4: string; maskedPan: string; isTest: boolean };
    };
    assert.equal(card.brand, "VISA");
    assert.equal(card.last4, "4242");
    assert.equal(card.isTest, true);
    assert.equal(card.maskedPan, "**** **** **** 4242");

    const badPan = await fetch(`${testServer.url}/api/accounts/cards`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ pan: "1234567812345678" })
    });
    assert.equal(badPan.status, 400);

    const deposit = await fetch(`${testServer.url}/api/accounts/deposits`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ cardId: card.id, amount: "1000.50" })
    });
    assert.equal(deposit.status, 201);
    const { transaction: depositTx } = await deposit.json() as {
      transaction: { id: string; status: string; amount: string };
    };
    assert.equal(depositTx.status, "COMPLETED");
    assert.equal(depositTx.amount, "1000.5");

    const statementAfterDeposit = await fetch(`${testServer.url}/api/accounts/statement`, {
      headers: investorHeaders
    });
    assert.equal(statementAfterDeposit.status, 200);
    const statement = await statementAfterDeposit.json() as {
      account: { cashBalance: string };
      transactions: { type: string }[];
    };
    assert.equal(statement.account.cashBalance, "1000.5");
    assert.equal(statement.transactions.length, 1);
    assert.equal(statement.transactions[0]!.type, "DEPOSIT");

    const overWithdraw = await fetch(`${testServer.url}/api/accounts/withdrawals`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ amount: "2000" })
    });
    assert.equal(overWithdraw.status, 422);

    const withdraw = await fetch(`${testServer.url}/api/accounts/withdrawals`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ cardId: card.id, amount: "250.25" })
    });
    assert.equal(withdraw.status, 201);
    const afterWithdraw = await fetch(`${testServer.url}/api/accounts`, {
      headers: investorHeaders
    });
    const { account: afterWithdrawAccount } = await afterWithdraw.json() as {
      account: { cashBalance: string };
    };
    assert.equal(afterWithdrawAccount.cashBalance, "750.25");

    const declineCard = await fetch(`${testServer.url}/api/accounts/cards`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ pan: "4000 0000 0000 0002" })
    });
    assert.equal(declineCard.status, 201);
    const { card: declineCardView } = await declineCard.json() as {
      card: { id: string };
    };
    const declinedDeposit = await fetch(`${testServer.url}/api/accounts/deposits`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ cardId: declineCardView.id, amount: "10" })
    });
    assert.equal(declinedDeposit.status, 402);

    const rubCurrency = await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "RUB" },
      select: { id: true }
    });
    const portfolio = await testServer.prisma.portfolio.create({
      data: {
        userId: investor.id,
        name: "RUB portfolio",
        baseCurrencyId: rubCurrency.id
      },
      select: { id: true }
    });
    portfolioId = portfolio.id;

    const missingRate = await fetch(`${testServer.url}/api/accounts/portfolio-transfers`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({
        portfolioId: portfolio.id,
        direction: "TO_PORTFOLIO",
        amount: "100"
      })
    });
    assert.equal(missingRate.status, 422);

    const investorRateWrite = await fetch(`${testServer.url}/api/currency-rates`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({
        baseCurrencyCode: "USD",
        quoteCurrencyCode: "RUB",
        rate: "90"
      })
    });
    assert.equal(investorRateWrite.status, 403);

    const adminRate = await fetch(`${testServer.url}/api/currency-rates`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        baseCurrencyCode: "USD",
        quoteCurrencyCode: "RUB",
        rate: "90"
      })
    });
    assert.equal(adminRate.status, 200);

    const transfer = await fetch(`${testServer.url}/api/accounts/portfolio-transfers`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({
        portfolioId: portfolio.id,
        direction: "TO_PORTFOLIO",
        amount: "100"
      })
    });
    assert.equal(transfer.status, 201);
    const { transaction: transferTx } = await transfer.json() as {
      transaction: {
        type: string;
        fx?: { amount: string; currencyCode: string; rate: string; direction: string };
      };
    };
    assert.equal(transferTx.type, "PORTFOLIO_INVEST");
    assert.equal(transferTx.fx?.currencyCode, "RUB");
    assert.equal(transferTx.fx?.rate, "90");
    assert.equal(transferTx.fx?.direction, "DIRECT");

    const portfolioAfterInvest = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      select: { investedAmount: true }
    });
    assert.equal(portfolioAfterInvest.investedAmount.toString(), "9000");

    const payout = await fetch(`${testServer.url}/api/accounts/portfolio-transfers`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({
        portfolioId: portfolio.id,
        direction: "FROM_PORTFOLIO",
        amount: "50"
      })
    });
    assert.equal(payout.status, 201);
    const portfolioAfterPayout = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      select: { investedAmount: true }
    });
    assert.equal(portfolioAfterPayout.investedAmount.toString(), "4500");

    const finalAccount = await testServer.prisma.account.findUniqueOrThrow({
      where: { userId: investor.id },
      select: { cashBalance: true }
    });
    assert.equal(finalAccount.cashBalance.toString(), "700.25");

    const ledger = await fetch(`${testServer.url}/api/accounts/ledger?limit=50`, {
      headers: investorHeaders
    });
    assert.equal(ledger.status, 200);
    const ledgerBody = await ledger.json() as { items: { direction: string }[] };
    assert.ok(ledgerBody.items.length >= 6);

    const blockCard = await fetch(`${testServer.url}/api/accounts/cards/${card.id}`, {
      method: "DELETE",
      headers: investorHeaders
    });
    assert.equal(blockCard.status, 200);
    const depositOnBlocked = await fetch(`${testServer.url}/api/accounts/deposits`, {
      method: "POST",
      headers: investorHeaders,
      body: JSON.stringify({ cardId: card.id, amount: "10" })
    });
    assert.equal(depositOnBlocked.status, 409);
  } finally {
    if (portfolioId) {
      await testServer.prisma.portfolio.delete({ where: { id: portfolioId } }).catch(() => undefined);
    }
    for (const userId of userIds) {
      await testServer.prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await testServer.close();
  }
});
