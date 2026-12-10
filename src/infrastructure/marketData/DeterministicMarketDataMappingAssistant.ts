import type { MarketDataMappingAssistant } from "../../application/ports/MarketDataMappingAssistant.js";
import type {
  JsonPathSegment,
  MarketDataMappingCandidate,
  MarketDataMappingSuggestion,
  RealtimeQuoteField
} from "../../application/marketData/MarketDataTypes.js";

interface RecordCandidate {
  recordPath: JsonPathSegment[];
  record: Record<string, unknown>;
  isCollection: boolean;
}

interface FieldMatch {
  path: JsonPathSegment[];
  aliasRank: number;
}

const fieldAliases: Record<RealtimeQuoteField, readonly string[]> = {
  observedAt: ["observedat", "timestamp", "datetime", "quotetime", "tradedat", "time", "date", "ts"],
  lastPrice: ["lastprice", "price", "lasttradeprice", "last", "currentprice", "marketprice", "close"],
  bidPrice: ["bidprice", "bid", "bestbid"],
  askPrice: ["askprice", "ask", "bestask"]
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectRecordCandidates(
  sample: unknown,
  path: JsonPathSegment[],
  candidates: RecordCandidate[],
  depth: number
): void {
  if (depth > 10 || candidates.length >= 32) {
    return;
  }

  if (Array.isArray(sample)) {
    const record = sample.find(isRecord);
    if (record) {
      candidates.push({ recordPath: path, record, isCollection: true });
      collectNestedArrays(record, [...path, 0], candidates, depth + 1);
    }
    return;
  }

  if (!isRecord(sample)) {
    return;
  }
  if (path.length === 0) {
    candidates.push({ recordPath: [], record: sample, isCollection: false });
  }
  collectNestedArrays(sample, path, candidates, depth + 1);
}

function collectNestedArrays(
  value: Record<string, unknown>,
  path: JsonPathSegment[],
  candidates: RecordCandidate[],
  depth: number
): void {
  if (depth > 10 || candidates.length >= 32) {
    return;
  }

  for (const [key, nested] of Object.entries(value)) {
    const nestedPath = [...path, key];
    if (Array.isArray(nested)) {
      collectRecordCandidates(nested, nestedPath, candidates, depth + 1);
    } else if (isRecord(nested)) {
      collectNestedArrays(nested, nestedPath, candidates, depth + 1);
    }
  }
}

function collectLeaves(
  value: Record<string, unknown>,
  path: JsonPathSegment[],
  leaves: FieldMatch[],
  depth: number
): void {
  if (depth > 10 || leaves.length >= 5_000) {
    return;
  }

  for (const [key, nested] of Object.entries(value)) {
    const nestedPath = [...path, key];
    if (isRecord(nested)) {
      collectLeaves(nested, nestedPath, leaves, depth + 1);
      continue;
    }
    if (Array.isArray(nested)) {
      continue;
    }

    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const aliases of Object.values(fieldAliases)) {
      const aliasRank = aliases.indexOf(normalizedKey);
      if (aliasRank >= 0) {
        leaves.push({ path: nestedPath, aliasRank });
        break;
      }
    }
  }
}

function fieldMatches(
  leaves: readonly FieldMatch[],
  field: RealtimeQuoteField
): FieldMatch[] {
  const aliases = fieldAliases[field];
  const matches = leaves.flatMap((leaf) => {
    const fieldAliasRank = aliases.indexOf(
      leaf.path.at(-1)?.toString().toLowerCase().replace(/[^a-z0-9]/g, "") ?? ""
    );
    return fieldAliasRank >= 0 ? [{ ...leaf, aliasRank: fieldAliasRank }] : [];
  });
  if (matches.length === 0) {
    return [];
  }
  const bestRank = Math.min(...matches.map(({ aliasRank }) => aliasRank));
  return matches.filter(({ aliasRank }) => aliasRank === bestRank);
}

function buildCandidate(candidate: RecordCandidate): {
  result: MarketDataMappingCandidate;
  score: number;
} {
  const leaves: FieldMatch[] = [];
  collectLeaves(candidate.record, [], leaves, 0);

  const fields: MarketDataMappingCandidate["fields"] = {};
  const ambiguousFields: MarketDataMappingCandidate["ambiguousFields"] = {};
  for (const field of Object.keys(fieldAliases) as RealtimeQuoteField[]) {
    const matches = fieldMatches(leaves, field);
    if (matches.length === 1) {
      fields[field] = matches[0]!.path;
    } else if (matches.length > 1) {
      ambiguousFields[field] = matches.map(({ path }) => path);
    }
  }

  const missingRequiredFields: Array<"observedAt" | "lastPrice"> = [];
  if (!fields.observedAt) {
    missingRequiredFields.push("observedAt");
  }
  if (!fields.lastPrice) {
    missingRequiredFields.push("lastPrice");
  }
  const matchedCount = Object.keys(fields).length;
  const result = {
    recordPath: candidate.recordPath,
    fields,
    ambiguousFields,
    missingRequiredFields
  };
  const score =
    (2 - missingRequiredFields.length) * 100 +
    matchedCount * 10 +
    (candidate.isCollection ? 1 : 0);

  return { result, score };
}

export class DeterministicMarketDataMappingAssistant implements MarketDataMappingAssistant {
  async suggestRealtimeQuoteMapping(
    sample: unknown
  ): Promise<MarketDataMappingSuggestion> {
    const candidates: RecordCandidate[] = [];
    collectRecordCandidates(sample, [], candidates, 0);
    const ranked = candidates
      .map(buildCandidate)
      .sort((left, right) => right.score - left.score)
      .slice(0, 5);

    return {
      engine: "deterministic",
      administratorApprovalRequired: true,
      candidates: ranked.map(({ result }) => result)
    };
  }
}
