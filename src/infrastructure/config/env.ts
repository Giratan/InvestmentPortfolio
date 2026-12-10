import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  AI_PROVIDER: z.enum(["deterministic", "ollama", "openai"]).default("deterministic"),
  MARKET_DATA_MAPPING_ASSISTANT: z.string().min(1).default("deterministic"),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().min(1).default("qwen3:4b"),
  AI_OLLAMA_MODEL: z.string().min(1).optional(),
  AI_API_BASE_URL: z.string().url().optional(),
  AI_API_KEY: z.string().min(1).max(4_000).optional(),
  AI_API_MODEL: z.string().min(1).max(200).optional(),
  API_DOCS_ENABLED: z.enum(["true", "false"]).optional()
});

export type ServerEnv = z.infer<typeof envSchema>;

export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }
  return result.data;
}
