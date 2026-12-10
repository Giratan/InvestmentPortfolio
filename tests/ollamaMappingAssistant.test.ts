import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OllamaMappingAssistantError,
  OllamaMarketDataMappingAssistant
} from "../src/infrastructure/marketData/OllamaMarketDataMappingAssistant.js";

const sample = {
  response: {
    quotes: [{
      time: "2026-12-06T20:00:00Z",
      close: "145.25",
      bid: null
    }]
  }
};

function createAssistant(content: string, status = 200): OllamaMarketDataMappingAssistant {
  const fetchImplementation: typeof fetch = async () => new Response(
    JSON.stringify({ message: { content } }),
    {
      status,
      headers: { "content-type": "application/json" }
    }
  );
  return new OllamaMarketDataMappingAssistant(
    "http://127.0.0.1:11434",
    "qwen3:4b",
    fetchImplementation
  );
}

test("Ollama mapping suggestions are validated and require administrator approval", async () => {
  const assistant = createAssistant(JSON.stringify({
    candidates: [{
      recordPath: ["response", "quotes"],
      fields: {
        observedAt: ["time"],
        lastPrice: ["close"],
        bidPrice: ["bid"]
      },
      ambiguousFields: {}
    }]
  }));

  const suggestion = await assistant.suggestRealtimeQuoteMapping(sample);

  assert.equal(suggestion.engine, "ollama");
  assert.equal(suggestion.administratorApprovalRequired, true);
  assert.deepEqual(suggestion.candidates[0]?.recordPath, ["response", "quotes"]);
  assert.deepEqual(suggestion.candidates[0]?.missingRequiredFields, []);
});

test("Ollama receives the sample at the same root used to validate its paths", async () => {
  let receivedSample: string | undefined;
  const fetchImplementation: typeof fetch = async (_input, init) => {
    const requestBody = JSON.parse(String(init?.body)) as {
      messages: Array<{ content: string }>;
    };
    receivedSample = requestBody.messages[1]?.content;
    return new Response(JSON.stringify({
      message: {
        content: JSON.stringify({
          candidates: [{
            recordPath: ["response", "quotes"],
            fields: { observedAt: ["time"], lastPrice: ["close"] },
            ambiguousFields: {}
          }]
        })
      }
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  const assistant = new OllamaMarketDataMappingAssistant(
    "http://127.0.0.1:11434",
    "qwen3:4b",
    fetchImplementation
  );

  await assistant.suggestRealtimeQuoteMapping(sample);

  assert.equal(receivedSample, JSON.stringify(sample));
});

test("Ollama suggestions cannot return paths outside the supplied sample", async () => {
  const assistant = createAssistant(JSON.stringify({
    candidates: [{
      recordPath: ["response", "quotes"],
      fields: {
        observedAt: ["time"],
        lastPrice: ["nonexistent"]
      },
      ambiguousFields: {}
    }]
  }));

  await assert.rejects(
    assistant.suggestRealtimeQuoteMapping(sample),
    (error: unknown) =>
      error instanceof OllamaMappingAssistantError &&
      error.message.includes("outside the sample")
  );
});

test("Ollama mapping assistant refuses remote service URLs and reports service errors", async () => {
  assert.throws(
    () => new OllamaMarketDataMappingAssistant("http://192.168.1.20:11434", "qwen3:4b"),
    /local Ollama service/
  );
  await assert.rejects(
    createAssistant("{}", 503).suggestRealtimeQuoteMapping(sample),
    (error: unknown) =>
      error instanceof OllamaMappingAssistantError &&
      error.message.includes("could not generate")
  );
});
