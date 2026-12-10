import type { PrivateHistoricalQuoteRepository } from "../ports/PrivateHistoricalQuoteRepository.js";
import {
  InvalidHistoricalQuoteError,
  InvalidPrivateQuoteCsvError
} from "./QuoteErrors.js";
import type {
  HistoricalQuoteInput,
  HistoricalQuoteView
} from "./QuoteTypes.js";
import { validateHistoricalQuoteInput } from "./QuoteValidation.js";

const maximumCsvBytes = 1_000_000;
const maximumQuotes = 500;
const previewSampleSize = 10;
const requiredColumns = [
  "tradeDate",
  "openPrice",
  "closePrice",
  "highPrice",
  "lowPrice",
  "volume"
] as const;

interface CsvRecord {
  row: number;
  fields: string[];
}

export interface PrivateQuoteCsvPreview {
  valid: boolean;
  rowCount: number;
  sample: readonly HistoricalQuoteInput[];
  errors: readonly { row: number; message: string }[];
}

function parseRecords(csvText: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let line = 1;
  let recordLine = 1;
  let inQuotes = false;
  let afterQuote = false;

  const pushField = (): void => {
    fields.push(field);
    field = "";
    afterQuote = false;
  };
  const pushRecord = (): void => {
    pushField();
    records.push({ row: recordLine, fields });
    fields = [];
    recordLine = line + 1;
  };

  for (let index = 0; index < csvText.length; index++) {
    const character = csvText[index]!;
    if (inQuotes) {
      if (character === "\"") {
        if (csvText[index + 1] === "\"") {
          field += "\"";
          index++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        field += character;
        if (character === "\n" || character === "\r" && csvText[index + 1] !== "\n") {
          line++;
        } else if (character === "\r" && csvText[index + 1] === "\n") {
          field += "\n";
          index++;
          line++;
        }
      }
      continue;
    }

    if (afterQuote && character !== "," && character !== "\r" && character !== "\n") {
      throw new InvalidPrivateQuoteCsvError([{
        row: line,
        message: "Unexpected character after a quoted CSV field."
      }]);
    }
    if (character === "\"" && field.length === 0 && !afterQuote) {
      inQuotes = true;
    } else if (character === ",") {
      pushField();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && csvText[index + 1] === "\n") {
        index++;
      }
      pushRecord();
      line++;
      recordLine = line;
    } else if (character === "\"") {
      throw new InvalidPrivateQuoteCsvError([{
        row: line,
        message: "A quote may only begin a quoted CSV field."
      }]);
    } else {
      field += character;
    }
  }

  if (inQuotes) {
    throw new InvalidPrivateQuoteCsvError([{
      row: recordLine,
      message: "A quoted CSV field was not closed."
    }]);
  }
  if (field.length > 0 || fields.length > 0 || afterQuote) {
    pushRecord();
  }
  return records;
}

function parseQuoteRows(csvText: string): {
  quotes: HistoricalQuoteInput[];
  rowCount: number;
  errors: { row: number; message: string }[];
} {
  if (Buffer.byteLength(csvText, "utf8") > maximumCsvBytes) {
    return {
      quotes: [],
      rowCount: 0,
      errors: [{ row: 1, message: "CSV content must not exceed 1 MB." }]
    };
  }

  let records: CsvRecord[];
  try {
    records = parseRecords(csvText.replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error instanceof InvalidPrivateQuoteCsvError) {
      return { quotes: [], rowCount: 0, errors: [...error.issues] };
    }
    throw error;
  }

  const nonEmptyRecords = records.filter((record) =>
    record.fields.some((field) => field.trim().length > 0)
  );
  const header = nonEmptyRecords[0];
  if (!header) {
    return {
      quotes: [],
      rowCount: 0,
      errors: [{ row: 1, message: "CSV must include a header and quote rows." }]
    };
  }

  const columns = header.fields.map((field) => field.trim());
  if (
    columns.length !== requiredColumns.length ||
    new Set(columns).size !== requiredColumns.length ||
    requiredColumns.some((column) => !columns.includes(column))
  ) {
    return {
      quotes: [],
      rowCount: 0,
      errors: [{
        row: header.row,
        message: `CSV columns must be exactly: ${requiredColumns.join(", ")}.`
      }]
    };
  }
  const columnIndex = new Map(
    requiredColumns.map((column) => [column, columns.indexOf(column)] as const)
  );
  const dataRows = nonEmptyRecords.slice(1);
  const quotes: HistoricalQuoteInput[] = [];
  const errors: { row: number; message: string }[] = [];
  const dates = new Set<string>();

  if (dataRows.length === 0) {
    errors.push({ row: header.row + 1, message: "CSV must include at least one quote row." });
  }
  if (dataRows.length > maximumQuotes) {
    errors.push({
      row: dataRows[maximumQuotes]!.row,
      message: `CSV must contain no more than ${maximumQuotes} quote rows.`
    });
  }

  for (const record of dataRows.slice(0, maximumQuotes)) {
    if (record.fields.length !== columns.length) {
      errors.push({ row: record.row, message: "The row has a different number of columns than the header." });
      continue;
    }
    const quote: HistoricalQuoteInput = {
      tradeDate: record.fields[columnIndex.get("tradeDate")!]!.trim(),
      openPrice: record.fields[columnIndex.get("openPrice")!]!.trim(),
      closePrice: record.fields[columnIndex.get("closePrice")!]!.trim(),
      highPrice: record.fields[columnIndex.get("highPrice")!]!.trim(),
      lowPrice: record.fields[columnIndex.get("lowPrice")!]!.trim(),
      volume: record.fields[columnIndex.get("volume")!]!.trim()
    };
    try {
      validateHistoricalQuoteInput(quote);
    } catch (error) {
      if (!(error instanceof InvalidHistoricalQuoteError)) {
        throw error;
      }
      errors.push({ row: record.row, message: "Quote values or OHLC relationships are invalid." });
      continue;
    }
    if (dates.has(quote.tradeDate)) {
      errors.push({ row: record.row, message: "A quote date may only appear once." });
      continue;
    }
    dates.add(quote.tradeDate);
    quotes.push(quote);
  }

  return { quotes, rowCount: dataRows.length, errors };
}

export class PrivateQuoteCsvService {
  constructor(private readonly quotes: PrivateHistoricalQuoteRepository) {}

  preview(csvText: string): PrivateQuoteCsvPreview {
    const result = parseQuoteRows(csvText);
    return {
      valid: result.errors.length === 0,
      rowCount: result.rowCount,
      sample: result.quotes.slice(0, previewSampleSize),
      errors: result.errors
    };
  }

  async importForUser(
    userId: string,
    assetId: string,
    csvText: string
  ): Promise<readonly HistoricalQuoteView[]> {
    const result = parseQuoteRows(csvText);
    if (result.errors.length > 0) {
      throw new InvalidPrivateQuoteCsvError(result.errors);
    }
    if (result.quotes.length === 0) {
      throw new InvalidPrivateQuoteCsvError([{
        row: 1,
        message: "CSV must include at least one valid quote row."
      }]);
    }
    return this.quotes.upsertForUserAsset(userId, assetId, result.quotes);
  }

}
