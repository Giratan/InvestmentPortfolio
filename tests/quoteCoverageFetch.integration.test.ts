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

const fakeQuotes = [
  {
    tradeDate: "2024-01-02",
    openPrice: "100",
    closePrice: "101",
    highPrice: "102",
    lowPrice: "99",
    volume: "10"
  },
  {
    tradeDate: "2024-01-03",
    openPrice: "101",
    closePrice: "102",
    highPrice: "103",
    lowPrice: "100",
    volume: "20"
  }
];

test("users can fetch provider quotes and inspect coverage", async () => {
  const calls: MarketDataQuery[] = [];
  const fakeProvider: MarketDataProvider = {
    async getHistoricalQuotes(_provider: MarketDataProviderView, query: MarketDataQuery) {
      calls.push(query);
      return fakeQuotes;
    }
  };
  const testServer = await createTestServer(
    undefined,
    undefined,
    undefined,
    fakeProvider
  );
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const adminEmail = `cov-admin-${suffix.toLowerCase()}@example.test`;
  const investorEmail = `cov-user-${suffix.toLowerCase()}@example.test`;
  const password = "Coverage-test-password-1";
  const code = `COV_PROVIDER_${suffix}`;
  const ids: string[] = [];

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    for (const [email, role] of [
      [adminEmail, UserRoleName.ADMIN],
      [investorEmail, UserRoleName.INVESTOR]
    ] as const) {
      const user = await testServer.prisma.user.create({
        data: {
          email,
          displayName: email,
          passwordHash,
          role: { connect: { name: role } }
        },
        select: { id: true }
      });
      ids.push(user.id);
    }

    const currency = await testServer.prisma.currency.create({
      data: { code: `C${suffix.slice(0, 6)}`, name: "Coverage currency" },
      select: { id: true }
    });
    ids.push(currency.id);
    const assetType = await testServer.prisma.assetType.findFirstOrThrow({
      where: { name: "STOCK" },
      select: { id: true }
    });
    const ticker = `COV${suffix.slice(0, 6)}`;
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker,
        name: "Coverage asset",
        assetType: { connect: { id: assetType.id } },
        currency: { connect: { id: currency.id } }
      },
      select: { id: true }
    });
    ids.push(asset.id);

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
        name: "Coverage provider",
        endpointTemplate: "https://cov.example.test/{ticker}"
      })
    });
    assert.equal(createResponse.status, 201);
    const provider = (await createResponse.json() as { item: { id: string } }).item;
    ids.push(provider.id);
    const approve = await fetch(
      `${testServer.url}/api/market-data/sources/${provider.id}`,
      {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({
          mappingProfile: {
            version: 1,
            recordPath: [],
            observedAtPath: ["t"],
            lastPricePath: ["p"],
            historicalQuoteMapping: {
              tradeDatePath: ["d"],
              openPricePath: ["o"],
              closePricePath: ["c"],
              highPricePath: ["h"],
              lowPricePath: ["l"],
              volumePath: ["v"]
            }
          },
          isEnabled: true
        })
      }
    );
    assert.equal(approve.status, 200);

    const investorSession = await login(testServer.url, investorEmail, password);
    const investorHeaders = {
      "content-type": "application/json",
      cookie: investorSession.cookie,
      "x-csrf-token": investorSession.csrfToken
    };

    const coverageBefore = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes/coverage?from=2024-01-01&through=2024-01-31`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(coverageBefore.status, 200);
    const before = await coverageBefore.json() as {
      item: { effectiveDateCount: number; analysisReady: boolean };
    };
    assert.equal(before.item.effectiveDateCount, 0);
    assert.equal(before.item.analysisReady, false);

    const fetchResponse = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes/fetch`,
      {
        method: "POST",
        headers: { ...investorHeaders, "idempotency-key": `cov-fetch-${suffix}` },
        body: JSON.stringify({ from: "2024-01-01", through: "2024-01-31" })
      }
    );
    assert.equal(fetchResponse.status, 200);
    const fetchResult = await fetchResponse.json() as {
      item: {
        totalImported: number;
        sources: Array<{ code: string; status: string; importedCount: number }>;
      };
    };
    assert.equal(fetchResult.item.totalImported, 2);
    assert.equal(fetchResult.item.sources[0]?.status, "imported");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.ticker, ticker);

    const coverageAfter = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes/coverage?from=2024-01-01&through=2024-01-31`,
      { headers: { cookie: investorSession.cookie } }
    );
    const after = await coverageAfter.json() as {
      item: {
        effectiveDateCount: number;
        shared: { coveredDates: string[]; bySource: Array<{ code: string }> };
      };
    };
    assert.equal(after.item.effectiveDateCount, 2);
    assert.deepEqual(after.item.shared.coveredDates, ["2024-01-02", "2024-01-03"]);
    assert(after.item.shared.bySource.some((source) => source.code === code));

    const badFetch = await fetch(
      `${testServer.url}/api/market-data/assets/${asset.id}/quotes/fetch`,
      {
        method: "POST",
        headers: investorHeaders,
        body: JSON.stringify({ through: "2024-01-31" })
      }
    );
    assert.equal(badFetch.status, 400);
  } finally {
    for (const id of ids) {
      await testServer.prisma.quote.deleteMany({
        where: { OR: [{ assetId: id }, { sourceId: id }] }
      }).catch(() => undefined);
    }
    await testServer.prisma.privateHistoricalQuote.deleteMany({
      where: { assetId: { in: ids } }
    }).catch(() => undefined);
    await testServer.prisma.asset.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
    await testServer.prisma.marketDataSource.deleteMany({
      where: { id: { in: ids } }
    }).catch(() => undefined);
    await testServer.prisma.currency.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
    await testServer.prisma.user.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
    await testServer.close();
  }
});
