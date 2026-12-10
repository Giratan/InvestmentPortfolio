import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AssetTypeName, UserRoleName } from "@prisma/client";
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

test("portfolio trades settle against invested amount and valuation aggregates positions", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Trades-test-password-123";
  const userIds: string[] = [];
  let portfolioId: string | undefined;
  let sourceId: string | undefined;

  try {
    await testServer.prisma.currencyRate.deleteMany({});
    const usd = await testServer.prisma.currency.findUniqueOrThrow({ where: { code: "USD" } });
    const rub = await testServer.prisma.currency.findUniqueOrThrow({ where: { code: "RUB" } });
    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const usdAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `T${suffix}`,
        name: "Trade test USD asset",
        assetTypeId: stockType.id,
        currencyId: usd.id
      }
    });
    const rubAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `R${suffix}`,
        name: "Trade test RUB asset",
        assetTypeId: stockType.id,
        currencyId: rub.id
      }
    });
    const outsiderAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `O${suffix}`,
        name: "Trade test outsider asset",
        assetTypeId: stockType.id,
        currencyId: usd.id
      }
    });

    const source = await testServer.prisma.marketDataSource.create({
      data: {
        code: `TRD_${suffix}`.slice(0, 64),
        name: "Trade test source",
        type: "ADMIN_IMPORT",
        isEnabled: true
      }
    });
    sourceId = source.id;
    await testServer.prisma.quote.create({
      data: {
        assetId: usdAsset.id,
        sourceId: source.id,
        tradeDate: new Date("2026-12-01T00:00:00.000Z"),
        openPrice: "110",
        closePrice: "120",
        highPrice: "125",
        lowPrice: "109",
        volume: "1000"
      }
    });
    await testServer.prisma.quote.create({
      data: {
        assetId: rubAsset.id,
        sourceId: source.id,
        tradeDate: new Date("2026-12-01T00:00:00.000Z"),
        openPrice: "49",
        closePrice: "55",
        highPrice: "56",
        lowPrice: "48",
        volume: "500"
      }
    });

    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const user = await testServer.prisma.user.create({
      data: {
        email: `trades-${suffix}@example.test`,
        displayName: "Trades User",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    userIds.push(user.id);
    const session = await login(testServer.url, user.email, password);
    const authHeaders = headers(session);

    const portfolio = await testServer.prisma.portfolio.create({
      data: {
        userId: user.id,
        name: "Trades portfolio",
        baseCurrencyId: usd.id,
        investedAmount: "10000",
        positions: {
          create: [
            {
              assetId: usdAsset.id,
              quantity: "10",
              weight: "60",
              purchasePrice: "100"
            },
            {
              assetId: rubAsset.id,
              quantity: "100",
              weight: "40",
              purchasePrice: "50"
            }
          ]
        }
      },
      include: { positions: true }
    });
    portfolioId = portfolio.id;

    const unauthenticated = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`);
    assert.equal(unauthenticated.status, 401);

    const outsiderTrade = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: outsiderAsset.id,
        side: "BUY",
        quantity: "1",
        price: "10"
      })
    });
    assert.equal(outsiderTrade.status, 422);

    const fxTradeBeforeRate = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: rubAsset.id,
        side: "BUY",
        quantity: "10",
        price: "5000"
      })
    });
    assert.equal(fxTradeBeforeRate.status, 422);

    await testServer.prisma.currencyRate.create({
      data: {
        baseCurrencyId: rub.id,
        quoteCurrencyId: usd.id,
        rate: "0.011",
        rateDate: new Date("2026-12-01T00:00:00.000Z"),
        source: "CBR"
      }
    });

    const overdraw = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: usdAsset.id,
        side: "BUY",
        quantity: "999",
        price: "100"
      })
    });
    assert.equal(overdraw.status, 422);

    const buy = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: usdAsset.id,
        side: "BUY",
        quantity: "5",
        price: "110",
        fee: "10"
      })
    });
    assert.equal(buy.status, 201);
    const { trade: buyTrade } = await buy.json() as {
      trade: { id: string; settledAmount: string; quantity: string };
    };
    assert.equal(buyTrade.settledAmount, "560");

    const afterBuy = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      include: { positions: true }
    });
    assert.equal(afterBuy.investedAmount.toString(), "9440");
    const usdPosition = afterBuy.positions.find((position) => position.assetId === usdAsset.id)!;
    assert.equal(usdPosition.quantity.toString(), "15");
    const expectedAvg = (10n * 100_000_000n + 5n * 110_000_000n) / 15n;
    assert.equal(usdPosition.purchasePrice.toString(), "103.33333333");
    void expectedAvg;

    const fxBuy = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: rubAsset.id,
        side: "BUY",
        quantity: "10",
        price: "5000"
      })
    });
    assert.equal(fxBuy.status, 201);
    const { trade: fxTrade } = await fxBuy.json() as {
      trade: { settledAmount: string; fxRate?: string; fxDirection?: string };
    };
    assert.equal(fxTrade.settledAmount, "550");
    assert.equal(fxTrade.fxRate, "0.011");

    const afterFxBuy = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      select: { investedAmount: true }
    });
    assert.equal(afterFxBuy.investedAmount.toString(), "8890");

    const oversell = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: usdAsset.id,
        side: "SELL",
        quantity: "16",
        price: "120"
      })
    });
    assert.equal(oversell.status, 422);

    const sell = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: usdAsset.id,
        side: "SELL",
        quantity: "10",
        price: "120"
      })
    });
    assert.equal(sell.status, 201);
    const afterSell = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      include: { positions: true }
    });
    assert.equal(afterSell.investedAmount.toString(), "10090");
    const usdPositionAfter = afterSell.positions.find((position) => position.assetId === usdAsset.id)!;
    assert.equal(usdPositionAfter.quantity.toString(), "5");

    const sellRemaining = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        assetId: usdAsset.id,
        side: "SELL",
        quantity: "5",
        price: "120"
      })
    });
    assert.equal(sellRemaining.status, 201);
    const afterFullSell = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolio.id },
      include: { positions: true }
    });
    assert.equal(afterFullSell.investedAmount.toString(), "10690");
    const usdPositionClosed = afterFullSell.positions.find((position) => position.assetId === usdAsset.id)!;
    assert.equal(usdPositionClosed.quantity.toString(), "0");

    const tradesList = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/trades?limit=10`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(tradesList.status, 200);
    const tradesBody = await tradesList.json() as { items: { side: string }[] };
    assert.equal(tradesBody.items.length, 4);

    const valuation = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/valuation`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(valuation.status, 200);
    const valuationBody = await valuation.json() as {
      portfolioCurrencyCode: string;
      investedAmount: string;
      unpricedPositions: number;
      positions: { assetId: string; marketValuePortfolioCurrency?: string; unrealizedProfitLoss?: string }[];
      totals: { marketValuePortfolioCurrency: string; totalPortfolioValue: string };
    };
    assert.equal(valuationBody.portfolioCurrencyCode, "USD");
    assert.equal(valuationBody.investedAmount, "10690");
    assert.equal(valuationBody.unpricedPositions, 0);

    const usdValuation = valuationBody.positions.find((position) => position.assetId === usdAsset.id)!;
    assert.equal(usdValuation.marketValuePortfolioCurrency, "0");
    const rubValuation = valuationBody.positions.find((position) => position.assetId === rubAsset.id)!;
    assert.equal(rubValuation.marketValuePortfolioCurrency, "66.55");
    assert.equal(valuationBody.totals.marketValuePortfolioCurrency, "66.55");
    assert.equal(valuationBody.totals.totalPortfolioValue, "10756.55");

    const taxReport = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/tax-report`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(taxReport.status, 200);
    const taxBody = await taxReport.json() as {
      trades: { side: string; realizedProfitLoss?: string }[];
      totals: { tradesCount: number; realizedProfitLoss: string; totalFees: string };
      truncated: boolean;
    };
    assert.equal(taxBody.truncated, false);
    assert.equal(taxBody.totals.tradesCount, 4);
    assert.equal(taxBody.totals.totalFees, "10");
    assert.equal(taxBody.totals.realizedProfitLoss, "250.00000005");
    const sellRows = taxBody.trades.filter((trade) => trade.side === "SELL");
    assert.equal(sellRows.length, 2);
    assert.deepEqual(
      sellRows.map((trade) => trade.realizedProfitLoss).sort(),
      ["166.6666667", "83.33333335"]
    );

    const taxCsv = await fetch(`${testServer.url}/api/portfolios/${portfolio.id}/tax-report/export`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(taxCsv.status, 200);
    const taxCsvText = await taxCsv.text();
    assert.match(taxCsvText, /realizedProfitLoss/);
    assert.match(taxCsvText, /83\.33333335/);

    const accountCreate = await fetch(`${testServer.url}/api/accounts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ currencyCode: "USD" })
    });
    assert.equal(accountCreate.status, 201);
    const { account } = await accountCreate.json() as { account: { id: string } };
    assert.ok(account.id);

    const cardCreate = await fetch(`${testServer.url}/api/accounts/cards`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ pan: "4242 4242 4242 4242" })
    });
    assert.equal(cardCreate.status, 201);
    const { card } = await cardCreate.json() as { card: { id: string } };

    const deposit = await fetch(`${testServer.url}/api/accounts/deposits`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ cardId: card.id, amount: "500" })
    });
    assert.equal(deposit.status, 201);

    const exportCsv = await fetch(`${testServer.url}/api/accounts/statement/export`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(exportCsv.status, 200);
    assert.match(exportCsv.headers.get("content-type") ?? "", /text\/csv/);
    const csv = await exportCsv.text();
    assert.match(csv, /DEPOSIT/);
    assert.match(csv, /"500"/);
  } finally {
    if (portfolioId) {
      await testServer.prisma.portfolio.delete({ where: { id: portfolioId } }).catch(() => undefined);
    }
    if (sourceId) {
      await testServer.prisma.marketDataSource.delete({ where: { id: sourceId } }).catch(() => undefined);
    }
    for (const userId of userIds) {
      await testServer.prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await testServer.close();
  }
});
