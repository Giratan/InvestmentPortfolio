import type { MarketDataMappingAssistant } from "../../application/ports/MarketDataMappingAssistant.js";
import { DeterministicMarketDataMappingAssistant } from "./DeterministicMarketDataMappingAssistant.js";
import { OllamaMarketDataMappingAssistant } from "./OllamaMarketDataMappingAssistant.js";

export function createMarketDataMappingAssistant(): MarketDataMappingAssistant {
  const provider = process.env.MARKET_DATA_MAPPING_ASSISTANT ?? "deterministic";
  if (provider === "deterministic") {
    return new DeterministicMarketDataMappingAssistant();
  }
  if (provider === "ollama") {
    return new OllamaMarketDataMappingAssistant(
      process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
      process.env.OLLAMA_MODEL ?? "qwen3:4b"
    );
  }
  throw new Error("MARKET_DATA_MAPPING_ASSISTANT must be 'deterministic' or 'ollama'.");
}
