import { z } from "zod";
import type {
  AIActivityProviderInput,
  AIActivityProviderOutput,
  AIProvider,
  AIProviderInput,
  AIProviderOutput
} from "../../application/ports/AIProvider.js";
import {
  activityFormat,
  activitySchema,
  activitySystemPrompt,
  AIProviderResponseError,
  explanationFormat,
  explanationSchema,
  explanationSystemPrompt,
  readLimitedJson
} from "./aiShared.js";

const requestTimeoutMilliseconds = 90_000;

const ollamaResponseSchema = z.object({
  message: z.object({ content: z.string() })
});

export class OllamaAIProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OllamaAIProviderError";
  }
}

export class OllamaAIProvider implements AIProvider {
  private readonly baseUrl: URL;
  private readonly fetchImplementation: typeof fetch;

  constructor(
    baseUrl: string,
    private readonly model: string,
    fetchImplementation: typeof fetch = fetch
  ) {
    let parsedBaseUrl: URL;
    try {
      parsedBaseUrl = new URL(baseUrl);
    } catch {
      throw new Error("OLLAMA_BASE_URL must be a loopback URL.");
    }
    const hostname = parsedBaseUrl.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      parsedBaseUrl.protocol !== "http:" ||
      !["127.0.0.1", "::1", "localhost"].includes(hostname) ||
      parsedBaseUrl.username ||
      parsedBaseUrl.password ||
      parsedBaseUrl.pathname !== "/" ||
      parsedBaseUrl.search ||
      parsedBaseUrl.hash
    ) {
      throw new Error("OLLAMA_BASE_URL must point to the local Ollama service.");
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}:[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(model)) {
      throw new Error("AI_OLLAMA_MODEL is invalid.");
    }
    this.baseUrl = parsedBaseUrl;
    this.fetchImplementation = fetchImplementation;
  }

  async explain(input: AIProviderInput): Promise<AIProviderOutput> {
    const content = await this.requestJson(
      explanationSystemPrompt,
      JSON.stringify(input.metrics),
      explanationFormat
    );
    const parsed = explanationSchema.safeParse(content);
    if (!parsed.success) {
      throw new OllamaAIProviderError("Ollama returned an invalid explanation structure.");
    }
    return {
      summary: parsed.data.summary,
      risks: parsed.data.risks,
      recommendations: parsed.data.recommendations,
      source: "external"
    };
  }

  async explainActivity(
    input: AIActivityProviderInput
  ): Promise<AIActivityProviderOutput> {
    const content = await this.requestJson(
      activitySystemPrompt,
      JSON.stringify(input.stats),
      activityFormat
    );
    const parsed = activitySchema.safeParse(content);
    if (!parsed.success) {
      throw new OllamaAIProviderError("Ollama returned an invalid activity insights structure.");
    }
    return {
      summary: parsed.data.summary,
      observations: parsed.data.observations,
      recommendations: parsed.data.recommendations,
      source: "external"
    };
  }

  private async requestJson(
    systemPrompt: string,
    userContent: string,
    format: Record<string, unknown>
  ): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMilliseconds);
    try {
      const response = await this.fetchImplementation(new URL("/api/chat", this.baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent }
          ],
          format,
          stream: false,
          think: false,
          options: { temperature: 0.2, num_predict: 1200 }
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new OllamaAIProviderError("Ollama could not generate a response.");
      }
      const envelope = ollamaResponseSchema.safeParse(
        await readLimitedJson(response, "Ollama returned an invalid response.")
      );
      if (!envelope.success) {
        throw new OllamaAIProviderError("Ollama returned an invalid chat response.");
      }
      try {
        return JSON.parse(envelope.data.message.content) as unknown;
      } catch {
        throw new OllamaAIProviderError("Ollama returned invalid JSON content.");
      }
    } catch (error) {
      if (error instanceof OllamaAIProviderError || error instanceof AIProviderResponseError) {
        throw error;
      }
      throw new OllamaAIProviderError("Could not complete the local Ollama request.");
    } finally {
      clearTimeout(timeout);
    }
  }
}
