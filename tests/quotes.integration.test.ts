import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AssetTypeName, MarketDataSourceType, UserRoleName } from "@prisma/client";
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
  const loginBody = await loginResponse.json() as { csrfToken: string };
  return { cookie: sessionCookie(loginResponse), csrfToken: loginBody.csrfToken };
}

test("historical quotes are validated, upserted, and available to authenticated analysis", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const adminEmail = `quote-admin-${suffix.toLowerCase()}@example.test`;
  const investorEmail = `quote-investor-${suffix.toLowerCase()}@example.test`;
  const password = "Quotes-test-password-123";
  const currencyCode = Array.from(
    randomBytes(3),
    (byte) => String.fromCharCode(65 + byte % 26)
  ).join("");
  const ticker = `Q${suffix}`;
  let adminId: string | undefined;
  let investorId: string | undefined;
  let currencyId: string | undefined;
  let assetId: string | undefined;
  let providerSourceId: string | undefined;

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "Quotes Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    adminId = admin.id;
    const investor = await testServer.prisma.user.create({
      data: {
        email: investorEmail,
        displayName: "Quotes Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true }
    });
    investorId = investor.id;

    const currency = await testServer.prisma.currency.create({
      data: { code: currencyCode, name: "Quote test currency" },
      select: { id: true }
    });
    currencyId = currency.id;
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker,
        name: "Quote test asset",
        assetType: { connect: { name: AssetTypeName.STOCK } },
        currency: { connect: { id: currency.id } }
      },
      select: { id: true }
    });
    assetId = asset.id;

    const anonymousResponse = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes?from=2025-01-01&through=2025-01-31`
    );
    assert.equal(anonymousResponse.status, 401);

    const adminSession = await login(testServer.url, adminEmail, password);
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };
    const importPath = `${testServer.url}/api/market-data/assets/${asset.id}/quotes/import`;
    const initialImport = await fetch(importPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        quotes: [
          {
            tradeDate: "2025-01-03",
            openPrice: "101",
            closePrice: "102",
            highPrice: "103",
            lowPrice: "100",
            volume: "2000"
          },
          {
            tradeDate: "2025-01-02",
            openPrice: "100",
            closePrice: "101",
            highPrice: "102",
            lowPrice: "99",
            volume: "1000"
          }
        ]
      })
    });
    assert.equal(initialImport.status, 200);
    const imported = await initialImport.json() as {
      items: Array<{ tradeDate: string; closePrice: string; source: { code: string } }>;
    };
    assert.deepEqual(imported.items.map(({ tradeDate }) => tradeDate), [
      "2025-01-02",
      "2025-01-03"
    ]);
    assert.equal(imported.items[0]?.source.code, "ADMIN_IMPORT");

    const refreshImport = await fetch(importPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        quotes: [{
          tradeDate: "2025-01-02",
          openPrice: "100",
          closePrice: "100.5",
          highPrice: "102",
          lowPrice: "99",
          volume: "1000"
        }]
      })
    });
    assert.equal(refreshImport.status, 200);

    const providerSource = await testServer.prisma.marketDataSource.create({
      data: {
        code: `TEST_PROVIDER_${suffix}`,
        name: "Quote test provider",
        type: MarketDataSourceType.PROVIDER,
        priority: 10,
        isEnabled: true
      },
      select: { id: true }
    });
    providerSourceId = providerSource.id;
    const observedAt = new Date("2025-01-02T15:04:05.123Z");
    const realtimeQuote = await testServer.prisma.realtimeQuote.create({
      data: {
        assetId: asset.id,
        sourceId: providerSource.id,
        observedAt,
        lastPrice: "100.12345678",
        bidPrice: "100.1",
        askPrice: "100.2"
      },
      select: { assetId: true, sourceId: true, observedAt: true, lastPrice: true }
    });
    assert.equal(realtimeQuote.assetId, asset.id);
    assert.equal(realtimeQuote.sourceId, providerSource.id);
    assert.equal(realtimeQuote.observedAt.toISOString(), observedAt.toISOString());
    assert.equal(realtimeQuote.lastPrice.toFixed(8), "100.12345678");

    await testServer.prisma.quote.create({
      data: {
        assetId: asset.id,
        sourceId: providerSource.id,
        tradeDate: new Date("2025-01-02T00:00:00.000Z"),
        openPrice: "100",
        closePrice: "100.25",
        highPrice: "102",
        lowPrice: "99",
        volume: "1000"
      }
    });

    const investorSession = await login(testServer.url, investorEmail, password);
    const historyResponse = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes?from=2025-01-02&through=2025-01-02`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json() as {
      items: Array<{
        tradeDate: string;
        closePrice: string;
        source: { code: string };
      }>;
    };
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0]?.tradeDate, "2025-01-02");
    assert.equal(history.items[0]?.closePrice, "100.25");
    assert.equal(history.items[0]?.source.code, `TEST_PROVIDER_${suffix}`);

    await testServer.prisma.marketDataSource.update({
      where: { id: providerSource.id },
      data: { isEnabled: false }
    });
    const fallbackHistoryResponse = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes?from=2025-01-02&through=2025-01-02`,
      { headers: { cookie: investorSession.cookie } }
    );
    const fallbackHistory = await fallbackHistoryResponse.json() as {
      items: Array<{ closePrice: string; source: { code: string } }>;
    };
    assert.equal(fallbackHistory.items[0]?.closePrice, "100.5");
    assert.equal(fallbackHistory.items[0]?.source.code, "ADMIN_IMPORT");

    const forbiddenImport = await fetch(importPath, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: investorSession.cookie,
        "x-csrf-token": investorSession.csrfToken
      },
      body: JSON.stringify({ quotes: [] })
    });
    assert.equal(forbiddenImport.status, 403);

    const invalidQuote = await fetch(importPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        quotes: [{
          tradeDate: "2025-01-04",
          openPrice: "100",
          closePrice: "101",
          highPrice: "99",
          lowPrice: "98",
          volume: "1000"
        }]
      })
    });
    assert.equal(invalidQuote.status, 400);

    const invalidRange = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes?from=2025-01-04&through=2025-01-01`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(invalidRange.status, 400);

    const missingAsset = await fetch(
      `${testServer.url}/api/market-data/assets/missing-asset/quotes?from=2025-01-01&through=2025-01-31`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(missingAsset.status, 404);
  } finally {
    if (assetId) {
      await testServer.prisma.asset.deleteMany({ where: { id: assetId } });
    }
    if (providerSourceId) {
      await testServer.prisma.marketDataSource.deleteMany({ where: { id: providerSourceId } });
    }
    if (currencyId) {
      await testServer.prisma.currency.deleteMany({ where: { id: currencyId } });
    }
    if (adminId) {
      await testServer.prisma.user.deleteMany({ where: { id: adminId } });
    }
    if (investorId) {
      await testServer.prisma.user.deleteMany({ where: { id: investorId } });
    }
    await testServer.close();
  }
});
