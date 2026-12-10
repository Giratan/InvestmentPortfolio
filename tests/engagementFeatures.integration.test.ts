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

async function createUser(
  prisma: { user: { create: (args: never) => Promise<{ id: string }> } },
  hasher: Argon2PasswordHasher,
  email: string,
  password: string,
  role: UserRoleName
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email,
      displayName: email.split("@")[0] ?? email,
      passwordHash: await hasher.hash(password),
      role: { connect: { name: role } }
    }
  } as never);
  return user.id;
}

test("corporate actions, watchlists, goals, notifications, rebalancing and benchmark endpoints", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Engagement-test-password-123";
  const hasher = new Argon2PasswordHasher();
  let assetId: string | undefined;
  let portfolioId: string | undefined;
  let sourceId: string | undefined;
  let adminSession: { cookie: string; csrfToken: string } | undefined;
  let userSession: { cookie: string; csrfToken: string } | undefined;

  try {
    const usd = await testServer.prisma.currency.findUniqueOrThrow({ where: { code: "USD" } });
    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker: `E${suffix}`,
        name: "Engagement test asset",
        assetTypeId: stockType.id,
        currencyId: usd.id
      }
    });
    assetId = asset.id;

    const adminEmail = `eng-admin-${suffix}@example.com`;
    const userEmail = `eng-user-${suffix}@example.com`;
    await createUser(testServer.prisma, hasher, adminEmail, password, UserRoleName.ADMIN);
    await createUser(testServer.prisma, hasher, userEmail, password, UserRoleName.INVESTOR);
    adminSession = await login(testServer.url, adminEmail, password);
    userSession = await login(testServer.url, userEmail, password);

    // Corporate action created by admin, then read by user.
    const exDate = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const payDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const dividend = await fetch(`${testServer.url}/api/corporate-actions`, {
      method: "POST",
      headers: headers(adminSession),
      body: JSON.stringify({
        assetId,
        type: "DIVIDEND",
        amountPerShare: "1.5",
        exDate,
        payDate
      })
    });
    assert.equal(dividend.status, 201);
    const actionBody = await dividend.json() as { action: { id: string } };

    const userCreate = await fetch(`${testServer.url}/api/corporate-actions`, {
      method: "POST",
      headers: headers(userSession),
      body: JSON.stringify({ assetId, type: "DIVIDEND", amountPerShare: "1", exDate })
    });
    assert.equal(userCreate.status, 403);

    // Portfolio with the asset + invested amount for valuation.
    const portfolio = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: headers(userSession),
      body: JSON.stringify({
        name: `Engagement ${suffix}`,
        baseCurrencyId: usd.id,
        positions: [{ assetId, quantity: "10", weight: "100", purchasePrice: "10" }]
      })
    });
    assert.equal(portfolio.status, 201);
    portfolioId = (await portfolio.json() as { item: { id: string } }).item.id;

    await testServer.prisma.portfolio.update({
      where: { id: portfolioId },
      data: { investedAmount: 1000 }
    });
    const source = await testServer.prisma.marketDataSource.create({
      data: {
        code: `ENG_${suffix}`.slice(0, 64),
        name: "Engagement test source",
        type: "ADMIN_IMPORT",
        isEnabled: true
      }
    });
    sourceId = source.id;
    await testServer.prisma.quote.create({
      data: {
        assetId,
        sourceId: source.id,
        tradeDate: new Date("2030-01-05T00:00:00.000Z"),
        openPrice: "10", closePrice: "12", highPrice: "13", lowPrice: "9", volume: "100"
      }
    });

    // Dividends summary for the portfolio.
    const dividends = await fetch(
      `${testServer.url}/api/corporate-actions/portfolios/${portfolioId}/dividends`,
      { headers: { cookie: userSession.cookie } }
    );
    assert.equal(dividends.status, 200);
    const dividendsBody = await dividends.json() as {
      positions: { upcomingDividends: { expectedAmount: string }[]; yieldOnCost?: string }[];
    };
    assert.equal(dividendsBody.positions.length, 1);
    assert.equal(dividendsBody.positions[0]?.upcomingDividends[0]?.expectedAmount, "15");

    // Rebalancing plan (single position => HOLD).
    const rebalancing = await fetch(
      `${testServer.url}/api/portfolios/${portfolioId}/rebalancing`,
      { headers: { cookie: userSession.cookie } }
    );
    assert.equal(rebalancing.status, 200);
    const plan = await rebalancing.json() as { suggestions: { suggestedSide: string }[] };
    assert.equal(plan.suggestions[0]?.suggestedSide, "HOLD");

    // Benchmark comparison.
    const benchmark = await fetch(
      `${testServer.url}/api/portfolios/${portfolioId}/benchmark`,
      { headers: { cookie: userSession.cookie } }
    );
    assert.equal(benchmark.status, 200);
    const comparison = await benchmark.json() as { unrealizedReturnPercent?: string };
    assert.ok(comparison.unrealizedReturnPercent !== undefined);

    // Watchlist CRUD with latest price.
    const watchlist = await fetch(`${testServer.url}/api/watchlists`, {
      method: "POST",
      headers: headers(userSession),
      body: JSON.stringify({ name: `Watch ${suffix}` })
    });
    assert.equal(watchlist.status, 201);
    const wlId = (await watchlist.json() as { watchlist: { id: string } }).watchlist.id;
    const item = await fetch(`${testServer.url}/api/watchlists/${wlId}/items`, {
      method: "POST",
      headers: headers(userSession),
      body: JSON.stringify({ assetId, note: "candidate" })
    });
    assert.equal(item.status, 201);
    const wlGet = await fetch(`${testServer.url}/api/watchlists/${wlId}`, {
      headers: { cookie: userSession.cookie }
    });
    assert.equal(wlGet.status, 200);
    const wlBody = await wlGet.json() as { watchlist: { items: { latestPrice?: string }[] } };
    assert.equal(wlBody.watchlist.items[0]?.latestPrice, "12");

    // Goal with progress.
    const goal = await fetch(`${testServer.url}/api/goals`, {
      method: "POST",
      headers: headers(userSession),
      body: JSON.stringify({
        name: `Goal ${suffix}`,
        type: "PORTFOLIO_VALUE",
        targetAmount: "5000",
        portfolioId
      })
    });
    assert.equal(goal.status, 201);
    const goalBody = await goal.json() as { goal: { progress?: { percentComplete: string } } };
    assert.ok(goalBody.goal.progress !== undefined);

    // Notifications: generate lazy dividend notification, list, mark read.
    const generate = await fetch(`${testServer.url}/api/notifications/generate`, {
      method: "POST",
      headers: headers(userSession)
    });
    assert.equal(generate.status, 200);
    const notifications = await fetch(`${testServer.url}/api/notifications`, {
      headers: { cookie: userSession.cookie }
    });
    assert.equal(notifications.status, 200);
    const notifBody = await notifications.json() as {
      items: { id: string; type: string }[];
      unreadCount: number;
    };
    assert.ok(notifBody.unreadCount >= 1);
    const notif = notifBody.items.find((n) => n.type === "DIVIDEND_UPCOMING");
    assert.ok(notif);
    const markRead = await fetch(`${testServer.url}/api/notifications/${notif!.id}/read`, {
      method: "POST",
      headers: headers(userSession)
    });
    assert.equal(markRead.status, 200);

    // Trades CSV export (empty but valid CSV).
    const csv = await fetch(`${testServer.url}/api/portfolios/${portfolioId}/trades/export`, {
      headers: { cookie: userSession.cookie }
    });
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /side,assetId,ticker/);

    // Cleanup corporate action.
    const del = await fetch(`${testServer.url}/api/corporate-actions/${actionBody.action.id}`, {
      method: "DELETE",
      headers: headers(adminSession)
    });
    assert.equal(del.status, 204);
  } finally {
    if (portfolioId) {
      await testServer.prisma.portfolio.delete({ where: { id: portfolioId } });
    }
    if (assetId) {
      await testServer.prisma.corporateAction.deleteMany({ where: { assetId } });
      await testServer.prisma.quote.deleteMany({ where: { assetId } });
      await testServer.prisma.watchlistItem.deleteMany({ where: { assetId } });
      await testServer.prisma.notification.deleteMany({});
      await testServer.prisma.goal.deleteMany({});
      await testServer.prisma.watchlist.deleteMany({});
      await testServer.prisma.asset.delete({ where: { id: assetId } });
    }
    if (sourceId) {
      await testServer.prisma.quote.deleteMany({ where: { sourceId } });
      await testServer.prisma.marketDataSource.delete({ where: { id: sourceId } });
    }
    await testServer.close();
  }
});
