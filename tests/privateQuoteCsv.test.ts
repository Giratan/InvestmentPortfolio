import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrivateHistoricalQuoteRepository } from "../src/application/ports/PrivateHistoricalQuoteRepository.js";
import { InvalidPrivateQuoteCsvError } from "../src/application/quotes/QuoteErrors.js";
import { PrivateQuoteCsvService } from "../src/application/quotes/PrivateQuoteCsvService.js";
import type {
  HistoricalQuoteInput,
  HistoricalQuoteView,
  LatestQuoteView
} from "../src/application/quotes/QuoteTypes.js";

const header = "tradeDate,openPrice,closePrice,highPrice,lowPrice,volume";
const validRow = "2025-01-02,100.00,101.25,102,99.5,1200";

class InMemoryPrivateQuoteRepository implements PrivateHistoricalQuoteRepository {
  calls = 0;
  savedQuotes: readonly HistoricalQuoteView[] = [];

  async upsertForUserAsset(
    _userId: string,
    assetId: string,
    quotes: readonly HistoricalQuoteInput[]
  ): Promise<readonly HistoricalQuoteView[]> {
    this.calls++;
    this.savedQuotes = quotes.map((quote, index) => ({
      ...quote,
      id: `private-${index}`,
      assetId,
      createdAt: new Date("2025-01-03T00:00:00.000Z"),
      source: {
        id: "USER_UPLOAD",
        code: "USER_UPLOAD",
        name: "User-uploaded CSV",
        type: "USER_UPLOAD"
      }
    }));
    return this.savedQuotes;
  }

  async listForUserAssets(): Promise<readonly HistoricalQuoteView[]> {
    return this.savedQuotes;
  }

  async listCoverageForUserAsset(): Promise<readonly string[]> {
    return [...new Set(this.savedQuotes.map((quote) => quote.tradeDate))].sort();
  }

  async listLatestForUserAssets(): Promise<readonly LatestQuoteView[]> {
    return [];
  }
}

test("private quote CSV preview accepts UTF-8 BOM and RFC-style quoted cells", () => {
  const service = new PrivateQuoteCsvService(new InMemoryPrivateQuoteRepository());
  const preview = service.preview(`\uFEFF${header}\r\n"${validRow.split(",").join("\",\"")}"\r\n`);
  assert.equal(preview.valid, true);
  assert.equal(preview.rowCount, 1);
  assert.deepEqual(preview.sample, [{
    tradeDate: "2025-01-02",
    openPrice: "100.00",
    closePrice: "101.25",
    highPrice: "102",
    lowPrice: "99.5",
    volume: "1200"
  }]);
  assert.deepEqual(preview.errors, []);
});

test("private quote CSV preview reports invalid OHLC values and duplicate dates", () => {
  const service = new PrivateQuoteCsvService(new InMemoryPrivateQuoteRepository());
  const preview = service.preview([
    header,
    validRow,
    "2025-01-02,100,100,100,100,1",
    "2025-01-03,100,100,99,98,1"
  ].join("\n"));
  assert.equal(preview.valid, false);
  assert.equal(preview.rowCount, 3);
  assert.deepEqual(preview.errors, [
    { row: 3, message: "A quote date may only appear once." },
    { row: 4, message: "Quote values or OHLC relationships are invalid." }
  ]);
});

test("private quote CSV import is atomic on validation errors and stores valid rows privately", async () => {
  const repository = new InMemoryPrivateQuoteRepository();
  const service = new PrivateQuoteCsvService(repository);

  await assert.rejects(
    service.importForUser("user-1", "asset-1", `${header}\n${validRow}\ninvalid`),
    InvalidPrivateQuoteCsvError
  );
  assert.equal(repository.calls, 0);

  const saved = await service.importForUser("user-1", "asset-1", `${header}\n${validRow}`);
  assert.equal(repository.calls, 1);
  assert.equal(saved[0]?.assetId, "asset-1");
  assert.equal(saved[0]?.source.type, "USER_UPLOAD");
});

test("private quote CSV rejects unsupported headers and malformed quoting", () => {
  const service = new PrivateQuoteCsvService(new InMemoryPrivateQuoteRepository());
  assert.equal(
    service.preview("date,open,close,high,low,volume\n2025-01-02,1,1,1,1,1").valid,
    false
  );
  assert.match(
    service.preview(`${header}\n"2025-01-02,1,1,1,1,1`).errors[0]?.message ?? "",
    /quoted CSV field was not closed/i
  );
});
