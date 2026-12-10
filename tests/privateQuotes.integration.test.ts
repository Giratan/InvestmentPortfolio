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
  const body = await loginResponse.json() as { csrfToken: string };
  return { cookie: sessionCookie(loginResponse), csrfToken: body.csrfToken };
}

function createWeekdayDates(count: number): Date[] {
  const dates: Date[] = [];
  const current = new Date("2025-01-02T00:00:00.000Z");
  while (dates.length < count) {
    if (current.getUTCDay() !== 0 && current.getUTCDay() !== 6) {
      dates.push(new Date(current));
    }
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

test("private CSV quotes fill missing public dates without overriding or leaking between users", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Private-quote-test-password-123";
  const userIds: string[] = [];
  let assetId: string | undefined;
  let sourceId: string | undefined;

  try {
    const currency = await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "RUB" },
      select: { id: true }
    });
    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker: `CSV${suffix}`,
        name: "Private CSV quote test asset",
        assetTypeId: stockType.id,
        currencyId: currency.id
      },
      select: { id: true }
    });
    assetId = asset.id;
    const source = await testServer.prisma.marketDataSource.create({
      data: {
        code: `PRIVATE_CSV_SHARED_${suffix}`,
        name: "Shared quote source",
        type: MarketDataSourceType.PROVIDER,
        priority: 10,
        isEnabled: true
      },
      select: { id: true }
    });
    sourceId = source.id;

    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const users = await Promise.all(["first", "second"].map((label) =>
      testServer.prisma.user.create({
        data: {
          email: `private-quotes-${label}-${suffix}@example.test`,
          displayName: `Private quote ${label}`,
          passwordHash,
          role: { connect: { name: UserRoleName.INVESTOR } }
        },
        select: { id: true, email: true }
      })
    ));
    userIds.push(...users.map(({ id }) => id));
    const sessions = await Promise.all(users.map(({ email }) =>
      login(testServer.url, email, password)
    ));
    const requestHeaders = sessions.map(({ cookie, csrfToken }) => ({
      "content-type": "application/json",
      cookie,
      "x-csrf-token": csrfToken
    }));
    const csvHeaders = requestHeaders.map((headers) => ({
      ...headers,
      "content-type": "text/csv; charset=utf-8"
    }));

    const dates = createWeekdayDates(253);
    await testServer.prisma.quote.createMany({
      data: dates.slice(0, 2).map((tradeDate) => ({
        assetId: asset.id,
        sourceId: source.id,
        tradeDate,
        openPrice: "100",
        closePrice: "100",
        highPrice: "100",
        lowPrice: "100",
        volume: "100"
      }))
    });
    const csvRows = dates.map((date, index) => {
      const price = index < 2 ? "200" : "100";
      return [
        date.toISOString().slice(0, 10),
        price,
        price,
        price,
        price,
        "100"
      ].join(",");
    });
    const csvText = [
      "tradeDate,openPrice,closePrice,highPrice,lowPrice,volume",
      ...csvRows
    ].join("\n");
    const assetQuotesUrl = `${testServer.url}/api/assets/${asset.id}/private-quotes`;

    const previewResponse = await fetch(`${assetQuotesUrl}/preview`, {
      method: "POST",
      headers: csvHeaders[0],
      body: csvText
    });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json() as {
      valid: boolean;
      rowCount: number;
      sample: unknown[];
      errors: unknown[];
    };
    assert.equal(preview.valid, true);
    assert.equal(preview.rowCount, 253);
    assert.equal(preview.sample.length, 10);
    assert.deepEqual(preview.errors, []);
    assert.equal(
      await testServer.prisma.privateHistoricalQuote.count({
        where: { userId: users[0]!.id, assetId: asset.id }
      }),
      0
    );

    const invalidCsv = [
      "tradeDate,openPrice,closePrice,highPrice,lowPrice,volume",
      "2025-01-02,100,101,99,98,1"
    ].join("\n");
    const invalidPreview = await fetch(`${assetQuotesUrl}/preview`, {
      method: "POST",
      headers: csvHeaders[0],
      body: invalidCsv
    });
    assert.equal(invalidPreview.status, 200);
    assert.equal(
      (await invalidPreview.json() as { valid: boolean }).valid,
      false
    );
    const invalidImport = await fetch(`${assetQuotesUrl}/import`, {
      method: "POST",
      headers: csvHeaders[0],
      body: invalidCsv
    });
    assert.equal(invalidImport.status, 400);
    assert.equal(
      await testServer.prisma.privateHistoricalQuote.count({
        where: { userId: users[0]!.id, assetId: asset.id }
      }),
      0
    );

    const importResponse = await fetch(`${assetQuotesUrl}/import`, {
      method: "POST",
      headers: csvHeaders[0],
      body: csvText
    });
    assert.equal(importResponse.status, 200);
    const imported = await importResponse.json() as {
      items: { source: { type: string } }[];
    };
    assert.equal(imported.items.length, 253);
    assert.equal(imported.items[0]?.source.type, "USER_UPLOAD");

    const firstPortfolio = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: requestHeaders[0],
      body: JSON.stringify({
        name: "Private fallback portfolio",
        baseCurrencyId: currency.id,
        positions: [{
          assetId: asset.id,
          quantity: "1",
          weight: "100",
          purchasePrice: "100"
        }]
      })
    });
    assert.equal(firstPortfolio.status, 201);
    const firstPortfolioBody = await firstPortfolio.json() as { item: { id: string } };
    const analysisResponse = await fetch(
      `${testServer.url}/api/portfolios/${firstPortfolioBody.item.id}/analysis`,
      {
        method: "POST",
        headers: requestHeaders[0],
        body: JSON.stringify({
          from: dates[0]!.toISOString().slice(0, 10),
          through: dates[252]!.toISOString().slice(0, 10),
          annualRiskFreeRate: "0"
        })
      }
    );
    assert.equal(analysisResponse.status, 200);
    const analysis = await analysisResponse.json() as {
      item: {
        periodReturn: number;
        annualizedVolatility: number;
        quoteSources: { code: string }[];
      };
    };
    assert.equal(analysis.item.periodReturn, 0);
    assert.equal(analysis.item.annualizedVolatility, 0);
    assert.deepEqual(
      analysis.item.quoteSources.map(({ code }) => code).sort(),
      ["PRIVATE_CSV_SHARED_" + suffix, "USER_UPLOAD"].sort()
    );
    assert.equal(
      (await testServer.prisma.quote.findMany({
        where: { assetId: asset.id },
        select: { closePrice: true }
      })).every(({ closePrice }) => closePrice.toString() === "100"),
      true
    );

    const secondPortfolio = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: requestHeaders[1],
      body: JSON.stringify({
        name: "Isolated private fallback portfolio",
        baseCurrencyId: currency.id,
        positions: [{
          assetId: asset.id,
          quantity: "1",
          weight: "100",
          purchasePrice: "100"
        }]
      })
    });
    assert.equal(secondPortfolio.status, 201);
    const secondPortfolioBody = await secondPortfolio.json() as { item: { id: string } };
    const isolatedAnalysis = await fetch(
      `${testServer.url}/api/portfolios/${secondPortfolioBody.item.id}/analysis`,
      {
        method: "POST",
        headers: requestHeaders[1],
        body: JSON.stringify({
          from: dates[0]!.toISOString().slice(0, 10),
          through: dates[252]!.toISOString().slice(0, 10),
          annualRiskFreeRate: "0"
        })
      }
    );
    assert.equal(isolatedAnalysis.status, 422);
    assert.match(
      (await isolatedAnalysis.json() as { error: { message: string } }).error.message,
      /253 synchronized daily quote dates/i
    );
    assert.equal(
      await testServer.prisma.privateHistoricalQuote.count({
        where: { userId: users[1]!.id, assetId: asset.id }
      }),
      0
    );
  } finally {
    if (userIds.length > 0) {
      await testServer.prisma.user.deleteMany({
        where: { id: { in: userIds } }
      });
    }
    if (assetId) {
      await testServer.prisma.asset.deleteMany({ where: { id: assetId } });
    }
    if (sourceId) {
      await testServer.prisma.marketDataSource.deleteMany({ where: { id: sourceId } });
    }
    await testServer.close();
  }
});
