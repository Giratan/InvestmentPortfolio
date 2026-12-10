import { z } from "zod";
import type {
  AIActivityProviderInput,
  AIActivityProviderOutput,
  AIProvider,
  AIProviderInput,
  AIProviderOutput
} from "../../application/ports/AIProvider.js";
import {
  activitySchema,
  activitySystemPrompt,
  AIProviderResponseError,
  explanationSchema,
  explanationSystemPrompt,
  readLimitedJson
} from "./aiShared.js";

const requestTimeoutMilliseconds = 90_000;

const openAiResponseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string() })
  })).min(1)
});

export class OpenAiCompatibleAIProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenAiCompatibleAIProviderError";
  }
}

export class OpenAiCompatibleAIProvider implements AIProvider {
  private readonly endpointUrl: URL;
  private readonly fetchImplementation: typeof fetch;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
    fetchImplementation: typeof fetch = fetch
  ) {
    let parsedBaseUrl: URL;
    try {
      parsedBaseUrl = new URL(baseUrl);
    } catch {
      throw new Error("AI_API_BASE_URL must be a valid https URL.");
    }
    if (
      parsedBaseUrl.protocol !== "https:" ||
      parsedBaseUrl.username ||
      parsedBaseUrl.password ||
      parsedBaseUrl.hash
    ) {
      throw new Error("AI_API_BASE_URL must be an https URL without credentials.");
    }
    if (!apiKey.trim() || apiKey.length > 4_000 || /[\r\n]/.test(apiKey)) {
      throw new Error("AI_API_KEY is invalid.");
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/.test(model)) {
      throw new Error("AI_API_MODEL is invalid.");
    }
    this.endpointUrl = new URL("/chat/completions", parsedBaseUrl);
    this.fetchImplementation = fetchImplementation;
  }

  async explain(input: AIProviderInput): Promise<AIProviderOutput> {
    const content = await this.requestJson(
      explanationSystemPrompt,
      JSON.stringify(input.metrics)
    );
    const parsed = explanationSchema.safeParse(content);
    if (!parsed.success) {
      throw new OpenAiCompatibleAIProviderError("AI API returned an invalid explanation structure.");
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
      JSON.stringify(input.stats)
    );
    const parsed = activitySchema.safeParse(content);
    if (!parsed.success) {
      throw new OpenAiCompatibleAIProviderError("AI API returned an invalid activity insights structure.");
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
    userContent: string
  ): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMilliseconds);
    try {
      const response = await this.fetchImplementation(this.endpointUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent }
          ],
          temperature: 0.2,
          max_tokens: 1200,
          response_format: { type: "json_object" }
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new OpenAiCompatibleAIProviderError("AI API could not generate a response.");
      }
      const envelope = openAiResponseSchema.safeParse(
        await readLimitedJson(response, "AI API returned an invalid response.")
      );
      if (!envelope.success) {
        throw new OpenAiCompatibleAIProviderError("AI API returned an invalid chat response.");
      }
      try {
        return JSON.parse(envelope.data.choices[0]!.message.content) as unknown;
      } catch {
        throw new OpenAiCompatibleAIProviderError("AI API returned invalid JSON content.");
      }
    } catch (error) {
      if (
        error instanceof OpenAiCompatibleAIProviderError ||
        error instanceof AIProviderResponseError
      ) {
        throw error;
      }
      throw new OpenAiCompatibleAIProviderError("Could not complete the AI API request.");
    } finally {
      clearTimeout(timeout);
    }
  }
}
