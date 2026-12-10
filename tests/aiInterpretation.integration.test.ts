import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { MarketDataSourceType, UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import type {
  AIActivityProviderInput,
  AIActivityProviderOutput,
  AIProvider,
  AIProviderInput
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

interface AnalysisInterpretationBody {
  summary: string;
  risks: string[];
  recommendations: string[];
  source: "deterministic" | "external";
}

async function runSingleAssetAnalysis(
  testServer: Awaited<ReturnType<typeof createTestServer>>,
  quoteDates: Date[]
): Promise<{ analysisId: string; interpretation: AnalysisInterpretationBody | null }> {
  const suffix = randomBytes(8).toString("hex");
  const password = "AI-interpretation-password-123";
  const passwordHash = await new Argon2PasswordHasher().hash(password);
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
      ticker: `AI${suffix}`,
      name: "AI interpretation asset",
      assetTypeId: stockType.id,
      currencyId: currency.id
    },
    select: { id: true }
  });
  const user = await testServer.prisma.user.create({
    data: {
      email: `ai-${suffix}@example.test`,
      displayName: "AI Investor",
      passwordHash,
      role: { connect: { name: UserRoleName.INVESTOR } }
    },
    select: { id: true, email: true }
  });
  const session = await login(testServer.url, user.email, password);
  const headers = {
    "content-type": "application/json",
    cookie: session.cookie,
    "x-csrf-token": session.csrfToken
  };
  const source = await testServer.prisma.marketDataSource.create({
    data: {
      code: `AI_SRC_${suffix}`,
      name: "AI interpretation source",
      type: MarketDataSourceType.PROVIDER,
      priority: 10,
      isEnabled: true
    },
    select: { id: true }
  });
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
  const portfolioResponse = await fetch(`${testServer.url}/api/portfolios`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "AI interpretation portfolio",
      baseCurrencyId: currency.id,
      positions: [{ assetId: asset.id, quantity: "1", weight: "100", purchasePrice: "100" }]
    })
  });
  assert.equal(portfolioResponse.status, 201);
  const portfolio = await portfolioResponse.json() as { item: { id: string } };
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
  const body = await analysisResponse.json() as {
    item: { analysisId: string; interpretation: AnalysisInterpretationBody | null };
  };
  return { analysisId: body.item.analysisId, interpretation: body.item.interpretation };
}

test("AI provider output becomes the interpretation with a mandatory disclaimer; failures fall back", async () => {
  const quoteDates = createWeekdayDates(253);
  let explainCalls = 0;
  let failNext = false;
  const aiProvider: AIProvider = {
    async explain(_input: AIProviderInput) {
      explainCalls += 1;
      if (failNext) {
        throw new Error("Simulated AI provider outage.");
      }
      return {
        summary: "AI-сводка: портфель показал нейтральную доходность.",
        risks: ["AI-риск: концентрация в одном активе."],
        recommendations: ["AI-рекомендация: пересмотреть веса."],
        source: "external"
      };
    },
    async explainActivity(_input: AIActivityProviderInput): Promise<AIActivityProviderOutput> {
      return {
        summary: "AI-сводка активности.",
        observations: ["AI-наблюдение."],
        recommendations: ["AI-рекомендация по использованию."],
        source: "external"
      };
    }
  };
  const testServer = await createTestServer(undefined, undefined, aiProvider);
  try {
    const external = await runSingleAssetAnalysis(testServer, quoteDates);
    assert.equal(explainCalls, 1);
    const interpretation = external.interpretation;
    assert(interpretation, "Interpretation should be saved with the analysis.");
    assert.equal(interpretation.source, "external");
    assert.equal(interpretation.summary, "AI-сводка: портфель показал нейтральную доходность.");
    assert.deepEqual(interpretation.risks, ["AI-риск: концентрация в одном активе."]);
    assert(interpretation.recommendations.includes("AI-рекомендация: пересмотреть веса."));
    assert(
      interpretation.recommendations.some((item) =>
        item.includes("не индивидуальная инвестиционная рекомендация")
      ),
      "External interpretations must carry the non-advisory disclaimer."
    );

    failNext = true;
    const fallback = await runSingleAssetAnalysis(testServer, quoteDates);
    assert.equal(fallback.interpretation?.source, "deterministic");
    assert.equal(fallback.interpretation?.recommendations.length, 0);
  } finally {
    await testServer.close();
  }
});
