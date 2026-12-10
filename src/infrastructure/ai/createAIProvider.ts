import type { AIProvider } from "../../application/ports/AIProvider.js";
import { DeterministicAIProvider } from "./DeterministicAIProvider.js";
import { OllamaAIProvider } from "./OllamaAIProvider.js";
import { OpenAiCompatibleAIProvider } from "./OpenAiCompatibleAIProvider.js";

export function createAIProvider(): AIProvider {
  const provider = process.env.AI_PROVIDER ?? "deterministic";
  if (provider === "deterministic") {
    return new DeterministicAIProvider();
  }
  if (provider === "ollama") {
    return new OllamaAIProvider(
      process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
      process.env.AI_OLLAMA_MODEL ?? process.env.OLLAMA_MODEL ?? "qwen3:4b"
    );
  }
  if (provider === "openai") {
    const baseUrl = process.env.AI_API_BASE_URL;
    const apiKey = process.env.AI_API_KEY;
    const model = process.env.AI_API_MODEL;
    if (!baseUrl || !apiKey || !model) {
      throw new Error(
        "AI_PROVIDER=openai requires AI_API_BASE_URL, AI_API_KEY and AI_API_MODEL."
      );
    }
    return new OpenAiCompatibleAIProvider(baseUrl, apiKey, model);
  }
  throw new Error("AI_PROVIDER must be 'deterministic', 'ollama' or 'openai'.");
}
