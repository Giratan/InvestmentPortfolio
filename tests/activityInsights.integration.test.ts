import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { MarketDataSourceType, UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import type {
  AIActivityProviderInput,
  AIActivityProviderOutput,
  AIProvider
} from "../src/application/ports/AIProvider.js";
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

interface InsightsBody {
  generatedAt: string;
  window: { eventsAnalysed: number; truncated: boolean };
  portfolios: { total: number; positionsTotal: number; withAnalyses: number };
  analyses: {
    total: number;
    latestAt: string | null;
    averagePeriodReturn: number | null;
    averageSharpeRatio: number | null;
  };
  activity: {
    eventsTotal: number;
    byAction: Record<string, number>;
    firstEventAt: string | null;
    lastEventAt: string | null;
  };
  narrative: {
    summary: string;
    observations: string[];
    recommendations: string[];
    source: string;
  };
}

test("activity insights aggregate portfolios, analyses and own events with a deterministic narrative", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Insights-test-password-123";
  const quoteDates = createWeekdayDates(253);
  const userIds: string[] = [];
  const assetIds: string[] = [];
  const sourceIds: string[] = [];
  const portfolioIds: string[] = [];

  try {
    assert.equal((await fetch(`${testServer.url}/api/activity-events/insights`)).status, 401);

    const currency = await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "RUB" },
      select: { id: true }
    });
    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: "STOCK" },
      select: { id: true }
    });
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker: `INS${suffix}`,
        name: "Insights asset",
        assetTypeId: stockType.id,
        currencyId: currency.id
      },
      select: { id: true }
    });
    assetIds.push(asset.id);
    const source = await testServer.prisma.marketDataSource.create({
      data: {
        code: `INS_SRC_${suffix}`,
        name: "Insights source",
        type: MarketDataSourceType.PROVIDER,
        priority: 10,
        isEnabled: true
      },
      select: { id: true }
    });
    sourceIds.push(source.id);
    await testServer.prisma.quote.createMany({
      data: quoteDates.map((tradeDate) => ({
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

    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const user = await testServer.prisma.user.create({
      data: {
        email: `insights-${suffix}@example.test`,
        displayName: "Insights Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    userIds.push(user.id);
    const session = await login(testServer.url, user.email, password);
    const headers = {
      "content-type": "application/json",
      cookie: session.cookie,
      "x-csrf-token": session.csrfToken
    };

    const portfolioResponse = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Insights portfolio",
        baseCurrencyId: currency.id,
        positions: [{ assetId: asset.id, quantity: "1", weight: "100", purchasePrice: "100" }]
      })
    });
    assert.equal(portfolioResponse.status, 201);
    const portfolio = await portfolioResponse.json() as { item: { id: string } };
    portfolioIds.push(portfolio.item.id);

    const analysisResponse = await fetch(
      `${testServer.url}/api/portfolios/${portfolio.item.id}/analysis`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          from: "2025-01-02",
          through: quoteDates[quoteDates.length - 1]!.toISOString().slice(0, 10),
          annualRiskFreeRate: "0.01"
        })
      }
    );
    assert.equal(analysisResponse.status, 200);

    const insightsResponse = await fetch(`${testServer.url}/api/activity-events/insights`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(insightsResponse.status, 200);
    const insights = await insightsResponse.json() as InsightsBody;

    assert.equal(insights.portfolios.total, 1);
    assert.equal(insights.portfolios.positionsTotal, 1);
    assert.equal(insights.portfolios.withAnalyses, 1);
    assert.equal(insights.analyses.total, 1);
    assert(insights.analyses.latestAt, "Expected a latest analysis timestamp.");
    assert.equal(typeof insights.analyses.averagePeriodReturn, "number");
    assert.equal(insights.activity.byAction.PORTFOLIO_ANALYSIS_COMPLETED, 1);
    assert((insights.activity.byAction.AUTH_LOGIN ?? 0) >= 1);
    assert(insights.activity.eventsTotal >= 3);
    assert.equal(insights.window.truncated, false);
    assert.equal(insights.narrative.source, "deterministic");
    assert(insights.narrative.summary.length > 0);
    assert(insights.narrative.observations.length > 0);
    assert(
      insights.narrative.recommendations.some((item) =>
        item.includes("не индивидуальная инвестиционная рекомендация")
      )
    );
  } finally {
    if (portfolioIds.length > 0) {
      await testServer.prisma.analysis.deleteMany({
        where: { portfolioId: { in: portfolioIds } }
      });
      await testServer.prisma.portfolio.deleteMany({
        where: { id: { in: portfolioIds } }
      });
    }
    if (assetIds.length > 0) {
      await testServer.prisma.quote.deleteMany({
        where: { assetId: { in: assetIds } }
      });
      await testServer.prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
    }
    if (sourceIds.length > 0) {
      await testServer.prisma.marketDataSource.deleteMany({
        where: { id: { in: sourceIds } }
      });
    }
    if (userIds.length > 0) {
      await testServer.prisma.auditEvent.deleteMany({
        where: {
          OR: [
            { userId: { in: userIds } },
            { entityId: { in: userIds } }
          ]
        }
      });
      await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testServer.close();
  }
});

test("activity insights use the configured AI provider narrative when available", async () => {
  let activityCalls = 0;
  const aiProvider: AIProvider = {
    async explain() {
      throw new Error("Portfolio explanation is not used by this test.");
    },
    async explainActivity(_input: AIActivityProviderInput): Promise<AIActivityProviderOutput> {
      activityCalls += 1;
      return {
        summary: "AI-нарратив: пользователь активен.",
        observations: ["AI-наблюдение: есть портфель."],
        recommendations: ["AI-совет: обновить котировки."],
        source: "external"
      };
    }
  };
  const testServer = await createTestServer(undefined, undefined, aiProvider);
  const suffix = randomBytes(6).toString("hex");
  const password = "Insights-ai-password-123";
  const userIds: string[] = [];

  try {
    const csrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const guestCookie = sessionCookie(csrfResponse);
    const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
    const email = `insights-ai-${suffix}@example.test`;
    const registerResponse = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({ email, password, displayName: "Insights AI" })
    });
    assert.equal(registerResponse.status, 201);
    const registered = await registerResponse.json() as { user: { id: string } };
    userIds.push(registered.user.id);

    const session = await login(testServer.url, email, password);
    const insightsResponse = await fetch(`${testServer.url}/api/activity-events/insights`, {
      headers: { cookie: session.cookie }
    });
    assert.equal(insightsResponse.status, 200);
    const insights = await insightsResponse.json() as InsightsBody;

    assert.equal(activityCalls, 1);
    assert.equal(insights.narrative.source, "external");
    assert.equal(insights.narrative.summary, "AI-нарратив: пользователь активен.");
    assert(insights.narrative.recommendations.includes("AI-совет: обновить котировки."));
    assert(
      insights.narrative.recommendations.some((item) =>
        item.includes("не индивидуальная инвестиционная рекомендация")
      )
    );
    assert.equal(insights.portfolios.total, 0);
    assert.equal(insights.analyses.total, 0);
  } finally {
    if (userIds.length > 0) {
      await testServer.prisma.auditEvent.deleteMany({
        where: {
          OR: [
            { userId: { in: userIds } },
            { entityId: { in: userIds } }
          ]
        }
      });
      await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testServer.close();
  }
});
