import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AssetTypeName, MarketDataSourceType, UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import type { BenchmarkRateRepository } from "../src/application/ports/BenchmarkRateRepository.js";
import type { BenchmarkRateObservation } from "../src/application/benchmarkRates/BenchmarkRateTypes.js";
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

function assertClose(actual: number, expected: number, tolerance = 0.00000001): void {
  assert(Math.abs(actual - expected) <= tolerance, `${actual} was not close to ${expected}`);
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

test("portfolio analysis applies fixed-weight scenario metrics and validates quote history", async () => {
  const quoteDates = createWeekdayDates(253);
  let benchmarkObservations: BenchmarkRateObservation[] = [];
  const benchmarkRateRepository: BenchmarkRateRepository = {
    async upsertObservations() {
      throw new Error("Benchmark analysis tests do not import rates.");
    },
    async listObservations(currencyCode, range) {
      return benchmarkObservations.filter((observation) =>
        observation.currencyCode === currencyCode &&
        observation.effectiveDate >= range.from &&
        observation.effectiveDate <= range.through
      );
    }
  };
  const testServer = await createTestServer(undefined, benchmarkRateRepository);
  const suffix = randomBytes(8).toString("hex");
  const password = "Analysis-test-password-123";
  let userId: string | undefined;
  const currencyIds: string[] = [];
  const assetIds: string[] = [];
  const sourceIds: string[] = [];

  try {
    const currency = await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "RUB" },
      select: { id: true }
    });

    const secondCurrencyCode = Array.from(randomBytes(3), (byte) =>
      String.fromCharCode(65 + byte % 26)
    ).join("");
    const secondCurrency = await testServer.prisma.currency.create({
      data: { code: secondCurrencyCode, name: `Analysis second currency ${suffix}` },
      select: { id: true }
    });
    currencyIds.push(secondCurrency.id);

    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const firstAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `A${suffix}`,
        name: "Analysis asset one",
        assetTypeId: stockType.id,
        currencyId: currency.id
      },
      select: { id: true }
    });
    assetIds.push(firstAsset.id);
    const secondAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `B${suffix}`,
        name: "Analysis asset two",
        assetTypeId: stockType.id,
        currencyId: currency.id
      },
      select: { id: true }
    });
    assetIds.push(secondAsset.id);
    const foreignCurrencyAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `C${suffix}`,
        name: "Analysis foreign currency asset",
        assetTypeId: stockType.id,
        currencyId: secondCurrency.id
      },
      select: { id: true }
    });
    assetIds.push(foreignCurrencyAsset.id);

    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const user = await testServer.prisma.user.create({
      data: {
        email: `analysis-${suffix}@example.test`,
        displayName: "Analysis Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    userId = user.id;
    const investorSession = await login(testServer.url, user.email, password);
    const headers = {
      "content-type": "application/json",
      cookie: investorSession.cookie,
      "x-csrf-token": investorSession.csrfToken
    };

    const preferredSource = await testServer.prisma.marketDataSource.create({
      data: {
        code: `PORT_ANALYSIS_${suffix}`,
        name: "<script>alert(\"x\")</script>& Provider",
        type: MarketDataSourceType.PROVIDER,
        priority: 10,
        isEnabled: true
      },
      select: { id: true }
    });
    sourceIds.push(preferredSource.id);
    const lowerPrioritySource = await testServer.prisma.marketDataSource.create({
      data: {
        code: `PORT_ANALYSIS_FALLBACK_${suffix}`,
        name: "Portfolio analysis fallback source",
        type: MarketDataSourceType.PROVIDER,
        priority: 50,
        isEnabled: true
      },
      select: { id: true }
    });
    sourceIds.push(lowerPrioritySource.id);

    const firstAssetPrices = ["100.00000000"];
    for (let returnIndex = 0; returnIndex < 252; returnIndex++) {
      const previousClose = Number(firstAssetPrices[returnIndex]);
      const nextClose = previousClose * (returnIndex < 13 ? 0.9 : 1.001);
      firstAssetPrices.push(nextClose.toFixed(8));
    }
    const secondAssetPrices = quoteDates.map(() => "100.00000000");
    await testServer.prisma.quote.createMany({
      data: [
        ...[
          firstAssetPrices,
          secondAssetPrices
        ].flatMap((prices, assetIndex) =>
          quoteDates.map((tradeDate, dateIndex) => ({
            assetId: assetIndex === 0 ? firstAsset.id : secondAsset.id,
            sourceId: preferredSource.id,
            tradeDate,
            openPrice: prices[dateIndex]!,
            closePrice: prices[dateIndex]!,
            highPrice: prices[dateIndex]!,
            lowPrice: prices[dateIndex]!,
            volume: "100"
          }))
        ),
        {
          assetId: firstAsset.id,
          sourceId: lowerPrioritySource.id,
          tradeDate: quoteDates[1]!,
          openPrice: "95",
          closePrice: "95",
          highPrice: "95",
          lowPrice: "95",
          volume: "100"
        }
      ]
    });

    const createPortfolio = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Analysis portfolio",
        baseCurrencyId: currency.id,
        positions: [
          { assetId: firstAsset.id, quantity: "1", weight: "50", purchasePrice: "100" },
          { assetId: secondAsset.id, quantity: "1", weight: "50", purchasePrice: "100" }
        ]
      })
    });
    assert.equal(createPortfolio.status, 201);
    const created = await createPortfolio.json() as { item: { id: string } };

    const analysisUrl = `${testServer.url}/api/portfolios/${created.item.id}/analysis`;
    const analysisResponse = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        annualRiskFreeRate: "0.01"
      })
    });
    assert.equal(analysisResponse.status, 200);
    const analysis = await analysisResponse.json() as {
      item: {
        analysisId: string;
        createdAt: string;
        methodology: string;
        positionWeights: { assetId: string; ticker: string; weight: string }[];
        quoteSources: { code: string; name: string }[];
        commonQuoteDateCount: number;
        dailyReturnObservationCount: number;
        periodReturn: number;
        annualizedReturn: number;
        annualizedVolatility: number;
        sharpeRatio: number | null;
        valueAtRisk95: number;
        concentrationIndex: number;
        diversificationIndex: number;
        annualRiskFreeRate: string;
        interpretation: {
          locale: "ru";
          source: "deterministic";
          summary: string;
          risks: string[];
          recommendations: string[];
        } | null;
      };
    };
    assert.match(analysis.item.analysisId, /^[a-z0-9]+$/i);
    assert(Number.isFinite(Date.parse(analysis.item.createdAt)));
    const scenarioReturns = firstAssetPrices.slice(1).map((close, index) =>
      (Number(close) / Number(firstAssetPrices[index]!) - 1) * 0.5
    );
    const meanReturn = scenarioReturns.reduce((sum, value) => sum + value, 0) /
      scenarioReturns.length;
    const dailyVolatility = Math.sqrt(
      scenarioReturns.reduce((sum, value) => sum + (value - meanReturn) ** 2, 0) /
      (scenarioReturns.length - 1)
    );
    let expectedGrowth = 1;
    for (const value of scenarioReturns) {
      expectedGrowth *= 1 + value;
    }
    const sortedReturns = [...scenarioReturns].sort((left, right) => left - right);
    const fifthPercentileReturn = sortedReturns[Math.ceil(0.05 * sortedReturns.length) - 1]!;
    const dailyRiskFreeRate = 1.01 ** (1 / 252) - 1;
    assert.equal(analysis.item.methodology, "fixed_weight_rebalanced_scenario");
    assert.deepEqual(analysis.item.positionWeights, [
      { assetId: firstAsset.id, ticker: `A${suffix}`, weight: "50" },
      { assetId: secondAsset.id, ticker: `B${suffix}`, weight: "50" }
    ]);
    assert.deepEqual(analysis.item.quoteSources, [{
      code: `PORT_ANALYSIS_${suffix}`,
      name: "<script>alert(\"x\")</script>& Provider"
    }]);
    assert.equal(analysis.item.commonQuoteDateCount, 253);
    assert.equal(analysis.item.dailyReturnObservationCount, 252);
    assertClose(analysis.item.periodReturn, expectedGrowth - 1);
    assertClose(analysis.item.annualizedReturn, expectedGrowth ** (252 / 252) - 1);
    assertClose(
      analysis.item.annualizedVolatility,
      dailyVolatility * Math.sqrt(252)
    );
    assertClose(analysis.item.valueAtRisk95, Math.max(0, -fifthPercentileReturn));
    assertClose(
      analysis.item.sharpeRatio!,
      ((meanReturn - dailyRiskFreeRate) / dailyVolatility) * Math.sqrt(252)
    );
    assertClose(analysis.item.concentrationIndex, 0.5);
    assertClose(analysis.item.diversificationIndex, 0.5);
    assert.equal(analysis.item.annualRiskFreeRate, "0.01");
    assert.equal(analysis.item.interpretation?.locale, "ru");
    assert.equal(analysis.item.interpretation?.source, "deterministic");
    assert.match(analysis.item.interpretation?.summary ?? "", /доходность/);
    assert.equal(analysis.item.interpretation?.risks.length, 4);
    assert.deepEqual(analysis.item.interpretation?.recommendations, []);

    const persistedAnalyses = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses?limit=1`,
      { headers }
    );
    assert.equal(persistedAnalyses.status, 200);
    const persistedBody = await persistedAnalyses.json() as {
      items: typeof analysis.item[];
      nextCursor: string | null;
    };
    assert.deepEqual(persistedBody.items, [analysis.item]);
    assert.equal(persistedBody.nextCursor, null);
    const savedRecord = await testServer.prisma.analysis.findUniqueOrThrow({
      where: { id: analysis.item.analysisId }
    });
    assert.equal(savedRecord.status, "COMPLETED");
    assert.equal(savedRecord.confidenceLevel.toString(), "0.95");
    assert.equal(savedRecord.resultSnapshot !== null, true);
    const savedInterpretations = await testServer.prisma.interpretation.findMany({
      where: { analysisId: analysis.item.analysisId }
    });
    assert.equal(savedInterpretations.length, 1);
    assert.equal(savedInterpretations[0]?.source, "deterministic");

    const reportResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/html`,
      { method: "POST", headers }
    );
    assert.equal(reportResponse.status, 201);
    assert.match(reportResponse.headers.get("content-type") ?? "", /^text\/html/);
    assert.match(
      reportResponse.headers.get("content-disposition") ?? "",
      /^attachment; filename="investment-portfolio-analysis-/
    );
    const reportId = reportResponse.headers.get("x-report-id");
    assert(reportId);
    const reportHtml = await reportResponse.text();
    assert.match(reportHtml, /^<!doctype html>/i);
    assert.match(reportHtml, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;&amp; Provider/);
    assert.doesNotMatch(reportHtml, /<script>alert\("x"\)<\/script>/);
    assert.match(reportHtml, /Модельный сценарий с фиксированными весами/);

    const savedReport = await testServer.prisma.report.findUniqueOrThrow({
      where: { id: reportId },
      include: { reportFormat: { select: { name: true } } }
    });
    assert.equal(savedReport.analysisId, analysis.item.analysisId);
    assert.equal(savedReport.reportFormat.name, "HTML");
    assert.deepEqual(savedReport.contentJson, {
      schemaVersion: 1,
      contentType: "text/html",
      html: reportHtml
    });

    const archivedReportResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/${reportId}`,
      { headers }
    );
    assert.equal(archivedReportResponse.status, 200);
    assert.equal(await archivedReportResponse.text(), reportHtml);

    const docxResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/docx`,
      { method: "POST", headers }
    );
    assert.equal(docxResponse.status, 201);
    assert.equal(
      docxResponse.headers.get("content-type"),
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    assert.match(
      docxResponse.headers.get("content-disposition") ?? "",
      /^attachment; filename="investment-portfolio-analysis-.*\.docx"$/
    );
    const docxReportId = docxResponse.headers.get("x-report-id");
    assert(docxReportId);
    const docxBytes = Buffer.from(await docxResponse.arrayBuffer());
    assert.deepEqual(docxBytes.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    const savedDocxReport = await testServer.prisma.report.findUniqueOrThrow({
      where: { id: docxReportId },
      include: { reportFormat: { select: { name: true } } }
    });
    assert.equal(savedDocxReport.analysisId, analysis.item.analysisId);
    assert.equal(savedDocxReport.reportFormat.name, "DOCX");
    assert.deepEqual(savedDocxReport.contentJson, {
      schemaVersion: 1,
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      base64: docxBytes.toString("base64")
    });

    const archivedDocxResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/${docxReportId}/docx`,
      { headers }
    );
    assert.equal(archivedDocxResponse.status, 200);
    assert.deepEqual(Buffer.from(await archivedDocxResponse.arrayBuffer()), docxBytes);

    const pdfResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/pdf`,
      { method: "POST", headers }
    );
    assert.equal(pdfResponse.status, 201);
    assert.equal(pdfResponse.headers.get("content-type"), "application/pdf");
    assert.match(
      pdfResponse.headers.get("content-disposition") ?? "",
      /^attachment; filename="investment-portfolio-analysis-.*\.pdf"$/
    );
    const pdfReportId = pdfResponse.headers.get("x-report-id");
    assert(pdfReportId);
    const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");
    assert(pdfBytes.includes(Buffer.from("/FontFile2")));
    assert(pdfBytes.includes(Buffer.from("/ToUnicode")));

    const savedPdfReport = await testServer.prisma.report.findUniqueOrThrow({
      where: { id: pdfReportId },
      include: { reportFormat: { select: { name: true } } }
    });
    assert.equal(savedPdfReport.analysisId, analysis.item.analysisId);
    assert.equal(savedPdfReport.reportFormat.name, "PDF");
    assert.deepEqual(savedPdfReport.contentJson, {
      schemaVersion: 1,
      contentType: "application/pdf",
      base64: pdfBytes.toString("base64")
    });

    const archivedPdfResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/${pdfReportId}/pdf`,
      { headers }
    );
    assert.equal(archivedPdfResponse.status, 200);
    assert.deepEqual(Buffer.from(await archivedPdfResponse.arrayBuffer()), pdfBytes);

    const unknownReportResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${analysis.item.analysisId}/reports/missing`,
      { headers }
    );
    assert.equal(unknownReportResponse.status, 404);

    const unauthorizedReport = await fetch(
      `${testServer.url}/api/portfolios/not-owned/analyses/${analysis.item.analysisId}/reports/html`,
      { method: "POST", headers }
    );
    assert.equal(unauthorizedReport.status, 404);
    assert.equal(await testServer.prisma.report.count({
      where: { analysisId: analysis.item.analysisId }
    }), 3);

    const missingBenchmarkRates = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        riskFreeRateMode: "benchmark"
      })
    });
    assert.equal(missingBenchmarkRates.status, 422);
    assert.match(
      (await missingBenchmarkRates.json() as { error: { message: string } }).error.message,
      /benchmark-rate history is missing/i
    );

    benchmarkObservations = quoteDates.map((date, index) => ({
      id: `test-ruonia-${suffix}-${index}`,
      currencyCode: "RUB",
      sourceCode: "RUONIA",
      effectiveDate: date.toISOString().slice(0, 10),
      annualRatePercent: "3.65",
      sourceUrl: "https://www.cbr.ru/hd_base/ruonia/dynamics/",
      fetchedAt: "2025-01-02T09:00:00.000Z"
    }));
    const benchmarkAnalysisResponse = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        riskFreeRateMode: "benchmark"
      })
    });
    assert.equal(benchmarkAnalysisResponse.status, 200);
    const benchmarkAnalysis = await benchmarkAnalysisResponse.json() as {
      item: typeof analysis.item & {
        riskFreeRateMode: string;
        annualRiskFreeRate: string | null;
        benchmarkRate: {
          currencyCode: string;
          sourceCode: string;
          dayCountBasis: string | number;
          fixings: {
            effectiveDate: string;
            annualRatePercent: string;
            sourceUrl: string;
            fetchedAt: string;
          }[];
        } | null;
      };
    };
    assert.equal(benchmarkAnalysis.item.riskFreeRateMode, "benchmark");
    assert.equal(benchmarkAnalysis.item.annualRiskFreeRate, null);
    assert.equal(benchmarkAnalysis.item.benchmarkRate?.sourceCode, "RUONIA");
    assert.equal(
      benchmarkAnalysis.item.benchmarkRate?.dayCountBasis,
      "ACT/ACT (365/366)"
    );
    assert.equal(benchmarkAnalysis.item.benchmarkRate?.fixings.length, 252);
    assert.equal(
      benchmarkAnalysis.item.benchmarkRate?.fixings[0]?.effectiveDate,
      "2025-01-02"
    );
    assert.equal(
      benchmarkAnalysis.item.benchmarkRate?.fixings[251]?.effectiveDate,
      quoteDates[251]!.toISOString().slice(0, 10)
    );
    const riskFreeReturns = quoteDates.slice(1).map((date, index) => {
      const previousDate = quoteDates[index]!;
      const calendarDays = (
        date.getTime() - previousDate.getTime()
      ) / 86_400_000;
      return 0.0365 * calendarDays / 365;
    });
    const differentialReturns = scenarioReturns.map((value, index) =>
      value - riskFreeReturns[index]!
    );
    const meanDifferentialReturn = differentialReturns.reduce(
      (sum, value) => sum + value,
      0
    ) / differentialReturns.length;
    assertClose(
      benchmarkAnalysis.item.sharpeRatio!,
      meanDifferentialReturn / dailyVolatility * Math.sqrt(252)
    );
    const benchmarkRecord = await testServer.prisma.analysis.findUniqueOrThrow({
      where: { id: benchmarkAnalysis.item.analysisId }
    });
    assert.equal(benchmarkRecord.riskFreeRate, null);
    assert.equal(
      (benchmarkRecord.resultSnapshot as { benchmarkRate: { fixings: unknown[] } })
        .benchmarkRate.fixings.length,
      252
    );
    const benchmarkReport = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${benchmarkAnalysis.item.analysisId}/reports/html`,
      { method: "POST", headers }
    );
    assert.equal(benchmarkReport.status, 201);
    const benchmarkReportHtml = await benchmarkReport.text();
    assert.match(benchmarkReportHtml, /Происхождение benchmark-ставки/);
    assert.match(benchmarkReportHtml, /2025-01-02/);
    assert.match(benchmarkReportHtml, /https:\/\/www\.cbr\.ru\/hd_base\/ruonia\/dynamics\//);
    const benchmarkDocxResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${benchmarkAnalysis.item.analysisId}/reports/docx`,
      { method: "POST", headers }
    );
    assert.equal(benchmarkDocxResponse.status, 201);
    assert.deepEqual(
      Buffer.from(await benchmarkDocxResponse.arrayBuffer()).subarray(0, 4),
      Buffer.from([0x50, 0x4b, 0x03, 0x04])
    );
    const benchmarkPdfResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${benchmarkAnalysis.item.analysisId}/reports/pdf`,
      { method: "POST", headers }
    );
    assert.equal(benchmarkPdfResponse.status, 201);
    assert.equal(
      Buffer.from(await benchmarkPdfResponse.arrayBuffer())
        .subarray(0, 5)
        .toString("ascii"),
      "%PDF-"
    );

    const secondAnalysisResponse = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        annualRiskFreeRate: "0.01"
      })
    });
    assert.equal(secondAnalysisResponse.status, 200);
    const secondAnalysis = await secondAnalysisResponse.json() as {
      item: typeof analysis.item;
    };
    const firstPageResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses?limit=1`,
      { headers }
    );
    assert.equal(firstPageResponse.status, 200);
    const firstPage = await firstPageResponse.json() as {
      items: typeof analysis.item[];
      nextCursor: string | null;
    };
    assert.deepEqual(firstPage.items, [secondAnalysis.item]);
    assert.equal(firstPage.nextCursor, secondAnalysis.item.analysisId);

    const secondPageResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses?limit=1&cursor=${firstPage.nextCursor}`,
      { headers }
    );
    assert.equal(secondPageResponse.status, 200);
    const secondPage = await secondPageResponse.json() as {
      items: typeof analysis.item[];
      nextCursor: string | null;
    };
    assert.deepEqual(secondPage.items, [benchmarkAnalysis.item]);
    assert.equal(secondPage.nextCursor, benchmarkAnalysis.item.analysisId);

    const thirdPageResponse = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses?limit=1&cursor=${secondPage.nextCursor}`,
      { headers }
    );
    assert.equal(thirdPageResponse.status, 200);
    const thirdPage = await thirdPageResponse.json() as {
      items: typeof analysis.item[];
      nextCursor: string | null;
    };
    assert.deepEqual(thirdPage.items, [analysis.item]);
    assert.equal(thirdPage.nextCursor, null);

    const legacySnapshot = JSON.parse(JSON.stringify(benchmarkRecord.resultSnapshot)) as {
      benchmarkRate: { dayCountBasis: number };
    };
    legacySnapshot.benchmarkRate.dayCountBasis = 365;
    await testServer.prisma.analysis.update({
      where: { id: benchmarkAnalysis.item.analysisId },
      data: { resultSnapshot: legacySnapshot }
    });
    const legacySnapshotList = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses`,
      { headers }
    );
    assert.equal(legacySnapshotList.status, 200);
    const legacySnapshotItems = await legacySnapshotList.json() as {
      items: {
        analysisId: string;
        benchmarkRate: { dayCountBasis: string | number } | null;
      }[];
    };
    const legacyAnalysis = legacySnapshotItems.items.find((item) =>
      item.analysisId === benchmarkAnalysis.item.analysisId
    );
    assert.equal(legacyAnalysis?.benchmarkRate?.dayCountBasis, 365);
    const legacyReport = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses/${benchmarkAnalysis.item.analysisId}/reports/html`,
      { method: "POST", headers }
    );
    assert.equal(legacyReport.status, 201);
    assert.match(await legacyReport.text(), /ACT\/365/);

    const invalidCursor = await fetch(
      `${testServer.url}/api/portfolios/${created.item.id}/analyses?cursor=unknown`,
      { headers }
    );
    assert.equal(invalidCursor.status, 400);

    const unknownPortfolio = await fetch(
      `${testServer.url}/api/portfolios/not-owned/analyses`,
      { headers }
    );
    assert.equal(unknownPortfolio.status, 404);

    const insufficientHistory: Response = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: quoteDates[0]!.toISOString().slice(0, 10),
        through: quoteDates[1]!.toISOString().slice(0, 10),
        annualRiskFreeRate: "0.01"
      })
    });
    assert.equal(insufficientHistory.status, 422);
    assert.equal(await testServer.prisma.analysis.count({
      where: { portfolioId: created.item.id }
    }), 3);

    await testServer.prisma.quote.create({
      data: {
        assetId: firstAsset.id,
        sourceId: preferredSource.id,
        tradeDate: new Date("2025-01-04T00:00:00.000Z"),
        openPrice: "100",
        closePrice: "100",
        highPrice: "100",
        lowPrice: "100",
        volume: "100"
      }
    });
    const misalignedHistory = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        annualRiskFreeRate: "0.01"
      })
    });
    assert.equal(misalignedHistory.status, 422);
    assert.equal(await testServer.prisma.analysis.count({
      where: { portfolioId: created.item.id }
    }), 3);

    const invalidRiskFreeRate: Response = await fetch(analysisUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: "2025-01-02",
        through: quoteDates[252]!.toISOString().slice(0, 10),
        annualRiskFreeRate: "1.01"
      })
    });
    assert.equal(invalidRiskFreeRate.status, 400);

    const foreignPortfolio = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Mixed currency portfolio",
        baseCurrencyId: currency.id,
        positions: [{
          assetId: foreignCurrencyAsset.id,
          quantity: "1",
          weight: "100",
          purchasePrice: "100"
        }]
      })
    });
    assert.equal(foreignPortfolio.status, 201);
    const foreignPortfolioBody = await foreignPortfolio.json() as { item: { id: string } };
    const mixedCurrencyAnalysis = await fetch(
      `${testServer.url}/api/portfolios/${foreignPortfolioBody.item.id}/analysis`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          from: "2025-01-02",
          through: quoteDates[252]!.toISOString().slice(0, 10),
          annualRiskFreeRate: "0.01"
        })
      }
    );
    assert.equal(mixedCurrencyAnalysis.status, 422);
  } finally {
    if (userId) {
      await testServer.prisma.user.deleteMany({ where: { id: userId } });
    }
    if (assetIds.length > 0) {
      await testServer.prisma.quote.deleteMany({ where: { assetId: { in: assetIds } } });
      await testServer.prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
    }
    if (sourceIds.length > 0) {
      await testServer.prisma.marketDataSource.deleteMany({
        where: { id: { in: sourceIds } }
      });
    }
    if (currencyIds.length > 0) {
      await testServer.prisma.currency.deleteMany({ where: { id: { in: currencyIds } } });
    }
    await testServer.close();
  }
});
