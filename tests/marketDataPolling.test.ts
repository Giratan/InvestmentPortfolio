import assert from "node:assert/strict";
import { test } from "node:test";
import { MarketDataPollingService } from "../src/application/marketData/MarketDataPollingService.js";
import type { MarketDataPollingRepository } from "../src/application/ports/MarketDataPollingRepository.js";
import type { RealtimeMarketDataFetcher } from "../src/application/ports/RealtimeMarketDataFetcher.js";
import type {
  ActiveMarketAsset,
  MarketDataPollErrorCode,
  MarketDataProviderView,
  RealtimeQuoteObservation
} from "../src/application/marketData/MarketDataTypes.js";
import { MarketDataFetchError } from "../src/application/marketData/MarketDataFetchError.js";
import { HttpsRealtimeMarketDataFetcher, isPublicInternetAddress } from "../src/infrastructure/marketData/HttpsRealtimeMarketDataFetcher.js";

const now = new Date("2026-12-06T20:00:00.000Z");
const mappingProfile = {
  version: 1 as const,
  recordPath: ["data", "quotes"],
  observedAtPath: ["timestamp"],
  lastPricePath: ["last"],
  bidPricePath: ["bid"],
  askPricePath: ["ask"]
};

const provider: MarketDataProviderView = {
  id: "provider-id",
  code: "TEST_PROVIDER",
  name: "Test provider",
  endpointTemplate: "https://quotes.example.test/{ticker}",
  authType: "NONE",
  credentialEnvKey: null,
  credentialHeaderName: null,
  priority: 10,
  pollIntervalSeconds: 60,
  mappingProfile,
  isEnabled: true,
  nextPollAt: now,
  pollLeaseUntil: null,
  lastPolledAt: null,
  lastSucceededAt: null,
  lastErrorCode: null,
  consecutiveFailures: 0,
  createdAt: now,
  updatedAt: now
};

class FakePollingRepository implements MarketDataPollingRepository {
  finishedPoll: {
    observations: readonly RealtimeQuoteObservation[];
    errorCode: MarketDataPollErrorCode | null;
  } | undefined;

  constructor(private readonly assets: readonly ActiveMarketAsset[]) {}

  async claimDueProviders(): Promise<readonly MarketDataProviderView[]> {
    return [provider];
  }

  async listActiveAssets(_limit: number): Promise<readonly ActiveMarketAsset[]> {
    return this.assets;
  }

  async finishProviderPoll(
    _providerId: string,
    _expectedUpdatedAt: Date,
    observations: readonly RealtimeQuoteObservation[],
    errorCode: MarketDataPollErrorCode | null
  ): Promise<void> {
    this.finishedPoll = { observations, errorCode };
  }
}

test("polling normalizes all active-asset responses before saving the batch", async () => {
  const assets = [
    { id: "asset-1", ticker: "AAA" },
    { id: "asset-2", ticker: "BBB" }
  ];
  const repository = new FakePollingRepository(assets);
  const fetcher: RealtimeMarketDataFetcher = {
    async fetch(_provider, ticker) {
      return {
        data: {
          quotes: [{
            timestamp: ticker === "AAA"
              ? "2026-12-06T19:59:00.000Z"
              : Date.parse("2026-12-06T19:59:00.000Z") / 1000,
            last: ticker === "AAA" ? "100.25" : 200.5,
            bid: "100.2",
            ask: "100.3"
          }]
        }
      };
    }
  };
  const service = new MarketDataPollingService(repository, fetcher, () => now);

  await service.runDueProviders();

  assert.equal(repository.finishedPoll?.errorCode, null);
  assert.deepEqual(
    repository.finishedPoll?.observations.map(({ assetId, lastPrice }) => ({
      assetId,
      lastPrice
    })).sort((left, right) => left.assetId.localeCompare(right.assetId)),
    [
      { assetId: "asset-1", lastPrice: "100.25" },
      { assetId: "asset-2", lastPrice: "200.5" }
    ]
  );
  assert(repository.finishedPoll?.observations.every(({ observedAt }) =>
    observedAt.toISOString() === "2026-12-06T19:59:00.000Z"
  ));
});

test("polling rejects a malformed ticker response without persisting partial quotes", async () => {
  const assets = [
    { id: "asset-1", ticker: "AAA" },
    { id: "asset-2", ticker: "BBB" }
  ];
  const repository = new FakePollingRepository(assets);
  const fetcher: RealtimeMarketDataFetcher = {
    async fetch(_provider, ticker) {
      return {
        data: {
          quotes: [{
            timestamp: "2026-12-06T19:59:00.000Z",
            last: "100.25",
            bid: ticker === "AAA" ? "100.2" : "101",
            ask: "100.3"
          }]
        }
      };
    }
  };
  const service = new MarketDataPollingService(repository, fetcher, () => now);

  await service.runDueProviders();

  assert.equal(repository.finishedPoll?.errorCode, "INVALID_RESPONSE");
  assert.deepEqual(repository.finishedPoll?.observations, []);
});

test("network fetch failures are stored as status codes without exposing response data", async () => {
  const repository = new FakePollingRepository([{ id: "asset-1", ticker: "AAA" }]);
  const fetcher: RealtimeMarketDataFetcher = {
    async fetch() {
      throw new MarketDataFetchError("HTTP_ERROR");
    }
  };
  const service = new MarketDataPollingService(repository, fetcher, () => now);

  await service.runDueProviders();

  assert.equal(repository.finishedPoll?.errorCode, "HTTP_ERROR");
  assert.deepEqual(repository.finishedPoll?.observations, []);
});

test("polling rejects a provider cycle above the configured asset limit", async () => {
  const assets = Array.from({ length: 1_001 }, (_value, index) => ({
    id: `asset-${index}`,
    ticker: `T${index}`
  }));
  const repository = new FakePollingRepository(assets);
  let fetchWasCalled = false;
  const fetcher: RealtimeMarketDataFetcher = {
    async fetch() {
      fetchWasCalled = true;
      return {};
    }
  };
  const service = new MarketDataPollingService(repository, fetcher, () => now);

  await service.runDueProviders();

  assert.equal(fetchWasCalled, false);
  assert.equal(repository.finishedPoll?.errorCode, "ASSET_LIMIT_EXCEEDED");
  assert.deepEqual(repository.finishedPoll?.observations, []);
});

test("poll persistence failures are recorded without committing partial quotes", async () => {
  const repository = new FakePollingRepository([{ id: "asset-1", ticker: "AAA" }]);
  const originalFinish = repository.finishProviderPoll.bind(repository);
  let firstAttempt = true;
  repository.finishProviderPoll = async (...args) => {
    if (firstAttempt) {
      firstAttempt = false;
      throw new Error("Temporary database failure");
    }
    await originalFinish(...args);
  };
  const fetcher: RealtimeMarketDataFetcher = {
    async fetch() {
      return {
        data: {
          quotes: [{
            timestamp: "2026-12-06T19:59:00.000Z",
            last: "100.25",
            bid: "100.2",
            ask: "100.3"
          }]
        }
      };
    }
  };
  const service = new MarketDataPollingService(repository, fetcher, () => now);

  await service.runDueProviders();

  assert.equal(repository.finishedPoll?.errorCode, "PERSISTENCE_ERROR");
  assert.deepEqual(repository.finishedPoll?.observations, []);
});

test("outbound polling only accepts public destination addresses", async () => {
  assert.equal(isPublicInternetAddress("8.8.8.8"), true);
  assert.equal(isPublicInternetAddress("10.0.0.1"), false);
  assert.equal(isPublicInternetAddress("169.254.169.254"), false);
  assert.equal(isPublicInternetAddress("2606:4700:4700::1111"), true);
  assert.equal(isPublicInternetAddress("::1"), false);

  const fetcher = new HttpsRealtimeMarketDataFetcher();
  await assert.rejects(
    fetcher.fetch({ ...provider, endpointTemplate: "https://127.0.0.1/{ticker}" }, "AAA"),
    (error: unknown) =>
      error instanceof MarketDataFetchError &&
      error.code === "CONFIGURATION_ERROR"
  );
});
