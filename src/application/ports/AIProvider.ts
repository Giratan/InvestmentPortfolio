export interface AIProviderInput {
  metrics: Readonly<Record<string, number | string>>;
  locale: "ru" | "en";
}

export interface AIProviderOutput {
  summary: string;
  risks: string[];
  recommendations: string[];
  source: "deterministic" | "external";
}

export interface AIActivityProviderInput {
  stats: Readonly<Record<string, number | string>>;
  locale: "ru" | "en";
}

export interface AIActivityProviderOutput {
  summary: string;
  observations: string[];
  recommendations: string[];
  source: "deterministic" | "external";
}

// Future integration seam: provider adapters implement this without exposing vendor SDKs.
export interface AIProvider {
  explain(input: AIProviderInput): Promise<AIProviderOutput>;
  explainActivity(input: AIActivityProviderInput): Promise<AIActivityProviderOutput>;
}
