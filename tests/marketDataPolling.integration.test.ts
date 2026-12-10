import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AssetTypeName, MarketDataSourceType } from "@prisma/client";
import { test } from "node:test";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";
import { PrismaMarketDataPollingRepository } from "../src/infrastructure/marketData/PrismaMarketDataPollingRepository.js";

test("provider polling writes realtime quotes and records success or failure state atomically", async () => {
  const prisma = createPrismaClient();
  await prisma.$connect();
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const currencyCode = Array.from(
    randomBytes(3),
    (byte) => String.fromCharCode(65 + byte % 26)
  ).join("");
  const ticker = `P${suffix}`;
  let currencyId: string | undefined;
  let assetId: string | undefined;
  let sourceId: string | undefined;

  try {
    const currency = await prisma.currency.create({
      data: { code: currencyCode, name: "Polling test currency" },
      select: { id: true }
    });
    currencyId = currency.id;
    const asset = await prisma.asset.create({
      data: {
        ticker,
        name: "Polling test asset",
        assetType: { connect: { name: AssetTypeName.STOCK } },
        currency: { connect: { id: currency.id } }
      },
      select: { id: true }
    });
    assetId = asset.id;
    const source = await prisma.marketDataSource.create({
      data: {
        code: `POLL_TEST_${suffix}`,
        name: "Polling test source",
        type: MarketDataSourceType.PROVIDER,
        isEnabled: true,
        endpointTemplate: "https://quotes.example.test/{ticker}",
        mappingProfile: {
          version: 1,
          recordPath: ["data", "quotes"],
          observedAtPath: ["timestamp"],
          lastPricePath: ["last"]
        }
      },
      select: { id: true, updatedAt: true }
    });
    sourceId = source.id;
    const repository = new PrismaMarketDataPollingRepository(prisma);
    const observedAt = new Date("2026-12-06T19:59:00.000Z");
    const completedAt = new Date("2026-12-06T20:00:00.000Z");

    await repository.finishProviderPoll(source.id, source.updatedAt, [{
      assetId: asset.id,
      observedAt,
      lastPrice: "125.12345678"
    }], null, completedAt);

    const savedQuote = await prisma.realtimeQuote.findUnique({
      where: {
        assetId_sourceId_observedAt: {
          assetId: asset.id,
          sourceId: source.id,
          observedAt
        }
      },
      select: { lastPrice: true }
    });
    const successfulSource = await prisma.marketDataSource.findUnique({
      where: { id: source.id },
      select: {
        lastPolledAt: true,
        lastSucceededAt: true,
        lastErrorCode: true,
        consecutiveFailures: true,
        updatedAt: true
      }
    });
    assert.equal(savedQuote?.lastPrice.toFixed(8), "125.12345678");
    assert.equal(successfulSource?.lastPolledAt?.toISOString(), completedAt.toISOString());
    assert.equal(successfulSource?.lastSucceededAt?.toISOString(), completedAt.toISOString());
    assert.equal(successfulSource?.lastErrorCode, null);
    assert.equal(successfulSource?.consecutiveFailures, 0);

    await repository.finishProviderPoll(
      source.id,
      successfulSource!.updatedAt,
      [],
      "HTTP_ERROR",
      new Date(completedAt.getTime() + 60_000)
    );
    const failedSource = await prisma.marketDataSource.findUnique({
      where: { id: source.id },
      select: { lastErrorCode: true, consecutiveFailures: true }
    });
    assert.equal(failedSource?.lastErrorCode, "HTTP_ERROR");
    assert.equal(failedSource?.consecutiveFailures, 1);
    assert(await prisma.realtimeQuote.findUnique({
      where: {
        assetId_sourceId_observedAt: {
          assetId: asset.id,
          sourceId: source.id,
          observedAt
        }
      },
      select: { id: true }
    }));
  } finally {
    if (assetId) {
      await prisma.realtimeQuote.deleteMany({ where: { assetId } });
      await prisma.asset.deleteMany({ where: { id: assetId } });
    }
    if (sourceId) {
      await prisma.marketDataSource.deleteMany({ where: { id: sourceId } });
    }
    if (currencyId) {
      await prisma.currency.deleteMany({ where: { id: currencyId } });
    }
    await prisma.$disconnect();
  }
});
