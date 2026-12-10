import assert from "node:assert/strict";
import { test } from "node:test";
import { DeterministicMarketDataMappingAssistant } from "../src/infrastructure/marketData/DeterministicMarketDataMappingAssistant.js";

test("mapping assistant proposes paths from a nested quote collection", async () => {
  const assistant = new DeterministicMarketDataMappingAssistant();
  const suggestion = await assistant.suggestRealtimeQuoteMapping({
    result: {
      items: [{
        quote_time: "2025-01-02T15:04:05.123Z",
        last_trade_price: "100.25",
        best_bid: "100.2",
        best_ask: "100.3"
      }]
    }
  });

  assert.equal(suggestion.engine, "deterministic");
  assert.equal(suggestion.administratorApprovalRequired, true);
  assert.equal(suggestion.candidates[0]?.recordPath.join("."), "result.items");
  assert.deepEqual(suggestion.candidates[0]?.fields, {
    observedAt: ["quote_time"],
    lastPrice: ["last_trade_price"],
    bidPrice: ["best_bid"],
    askPrice: ["best_ask"]
  });
  assert.deepEqual(suggestion.candidates[0]?.missingRequiredFields, []);
});

test("mapping assistant leaves equally plausible field paths unresolved", async () => {
  const assistant = new DeterministicMarketDataMappingAssistant();
  const suggestion = await assistant.suggestRealtimeQuoteMapping({
    timestamp: "2025-01-02T15:04:05.123Z",
    first: { price: "100.25" },
    second: { price: "100.5" }
  });

  assert.deepEqual(suggestion.candidates[0]?.ambiguousFields.lastPrice, [
    ["first", "price"],
    ["second", "price"]
  ]);
  assert.deepEqual(suggestion.candidates[0]?.missingRequiredFields, ["lastPrice"]);
});
