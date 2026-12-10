import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import type {
  MarketDataProvider,
  MarketDataQuery
} from "../src/application/ports/MarketDataProvider.js";
import type { MarketDataProviderView } from "../src/application/marketData/MarketDataTypes.js";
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

test("provider historical quotes import daily OHLCV with provenance", async () => {
  const calls: MarketDataQuery[] = [];
  const fakeProvider: MarketDataProvider = {
    async getHistoricalQuotes(_provider: MarketDataProviderView, query: MarketDataQuery) {
      calls.push(query);
      return [
        {
          tradeDate: "2024-01-02",
          openPrice: "100",
          closePrice: "101.5",
          highPrice: "102",
          lowPrice: "99.5",
          volume: "1000"
        },
        {
          tradeDate: "2024-01-03",
          openPrice: "101.5",
          closePrice: "100.25",
          highPrice: "102.5",
          lowPrice: "100",
          volume: "0"
        }
      ];
    }
  };
  const testServer = await createTestServer(
    undefined,
    undefined,
    undefined,
    fakeProvider
  );
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const adminEmail = `hist-admin-${suffix.toLowerCase()}@example.test`;
  const password = "Historical-import-password-1";
  const code = `HIST_PROVIDER_${suffix}`;
  let adminId: string | undefined;
  let providerId: string | undefined;
  let assetId: string | undefined;
  let currencyCode: string | undefined;

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "History Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    adminId = admin.id;

    currencyCode = `T${suffix.slice(0, 6)}`;
    const currency = await testServer.prisma.currency.create({
      data: { code: currencyCode, name: "Test currency" },
      select: { id: true, code: true }
    });
    const assetType = await testServer.prisma.assetType.findFirstOrThrow({
      where: { name: "STOCK" },
      select: { id: true }
    });
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker: `HIST${suffix.slice(0, 6)}`,
        name: "History test asset",
        assetType: { connect: { id: assetType.id } },
        currency: { connect: { id: currency.id } }
      },
      select: { id: true, ticker: true }
    });
    assetId = asset.id;

    const adminSession = await login(testServer.url, adminEmail, password);
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };

    const createResponse = await fetch(`${testServer.url}/api/market-data/sources`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code,
        name: "Historical provider",
        endpointTemplate: "https://hist.example.test/v1/{ticker}?from={from}&to={through}"
      })
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json() as { item: { id: string } };
    providerId = created.item.id;

    const mappingProfile = {
      version: 1,
      recordPath: ["data", "quotes"],
      observedAtPath: ["timestamp"],
      lastPricePath: ["last"],
      historicalQuoteMapping: {
        tradeDatePath: ["date"],
        openPricePath: ["open"],
        closePricePath: ["close"],
        highPricePath: ["high"],
        lowPricePath: ["low"],
        volumePath: ["volume"]
      }
    };
    const approve = await fetch(`${testServer.url}/api/market-data/sources/${providerId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ mappingProfile, isEnabled: true })
    });
    const approveText = await approve.text();
    assert.equal(approve.status, 200, approveText);

    const importPath = `${testServer.url}/api/market-data/sources/${providerId}/historical-quotes/import`;
    const importBody = {
      assetId: asset.id,
      from: "2024-01-01",
      through: "2024-01-31"
    };
    const idempotencyKey = `hist-import-${suffix}`;
    const importResponse = await fetch(importPath, {
      method: "POST",
      headers: { ...adminHeaders, "idempotency-key": idempotencyKey },
      body: JSON.stringify(importBody)
    });
    assert.equal(importResponse.status, 200);
    const importResult = await importResponse.json() as {
      item: { importedCount: number; sourceId: string };
    };
    assert.equal(importResult.item.importedCount, 2);
    assert.equal(importResult.item.sourceId, providerId);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      ticker: asset.ticker,
      currencyCode: currency.code,
      from: "2024-01-01",
      through: "2024-01-31"
    });

    const replayResponse = await fetch(importPath, {
      method: "POST",
      headers: { ...adminHeaders, "idempotency-key": idempotencyKey },
      body: JSON.stringify(importBody)
    });
    assert.equal(replayResponse.status, 200);
    assert.equal(calls.length, 1);

    const quotesResponse = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes?from=2024-01-01&through=2024-01-31`,
      { headers: { cookie: adminSession.cookie } }
    );
    assert.equal(quotesResponse.status, 200);
    const quotesBody = await quotesResponse.json() as {
      items: Array<{ tradeDate: string; source: { code: string } }>;
    };
    assert.deepEqual(
      quotesBody.items.map((item) => item.tradeDate),
      ["2024-01-02", "2024-01-03"]
    );
    assert(quotesBody.items.every((item) => item.source.code === code));

    const invalidRange = await fetch(importPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ ...importBody, from: "2024-02-01", through: "2024-01-01" })
    });
    assert.equal(invalidRange.status, 400);

    const auditEvents = await testServer.prisma.auditEvent.findMany({
      where: { action: "MARKET_DATA_HISTORICAL_QUOTES_IMPORTED", entityId: providerId },
      select: { details: true }
    });
    assert.equal(auditEvents.length, 1);
  } finally {
    try {
      if (assetId) {
        await testServer.prisma.quote.deleteMany({ where: { assetId } });
        await testServer.prisma.asset.deleteMany({ where: { id: assetId } });
      }
      if (providerId) {
        await testServer.prisma.marketDataSource.deleteMany({ where: { id: providerId } });
      }
      if (currencyCode) {
        await testServer.prisma.currency.deleteMany({ where: { code: currencyCode } });
      }
      if (adminId) {
        await testServer.prisma.user.deleteMany({ where: { id: adminId } });
      }
    } finally {
      await testServer.close();
    }
  }
});
