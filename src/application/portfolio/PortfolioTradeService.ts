import type { CurrencyRateService } from "../currencyRates/CurrencyRateService.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { PortfolioTradeRepository } from "../ports/PortfolioTradeRepository.js";
import {
  isValidAmount,
  parseScaled,
  scaledCompare,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";
import { MissingExchangeRateError } from "../accounts/AccountErrors.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";
import {
  InsufficientInvestedAmountError,
  InsufficientPositionQuantityError,
  InvalidTradeRequestError,
  TradeAssetNotInPortfolioError
} from "./PortfolioTradeErrors.js";
import type {
  PortfolioTradeView,
  TradePage,
  TradeWriteInput
} from "./PortfolioTradeTypes.js";

const maximumQuantity = "1000000000";
const maximumPrice = "1000000000";
const maximumFee = "1000000";
const maximumListLimit = 200;

function validatePositive(value: string, maximum: string, field: string): bigint {
  if (!isValidAmount(value) || parseScaled(value) <= 0n || scaledCompare(parseScaled(value), parseScaled(maximum)) > 0) {
    throw new InvalidTradeRequestError(`${field} is out of range.`);
  }
  return parseScaled(value);
}

function validateFee(value: string | undefined): bigint {
  if (value === undefined) {
    return 0n;
  }
  if (!isValidAmount(value) || scaledCompare(parseScaled(value), parseScaled(maximumFee)) > 0) {
    throw new InvalidTradeRequestError("Fee is out of range.");
  }
  return parseScaled(value);
}

export class PortfolioTradeService {
  constructor(
    private readonly portfolioRepository: PortfolioRepository,
    private readonly tradeRepository: PortfolioTradeRepository,
    private readonly currencyRateService: CurrencyRateService,
    private readonly now: () => Date = () => new Date()
  ) {}

  async execute(userId: string, portfolioId: string, input: TradeWriteInput): Promise<PortfolioTradeView> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    if (input.side !== "BUY" && input.side !== "SELL") {
      throw new InvalidTradeRequestError("Trade side must be BUY or SELL.");
    }
    const quantityScaled = validatePositive(input.quantity, maximumQuantity, "Quantity");
    const priceScaled = validatePositive(input.price, maximumPrice, "Price");
    const feeScaled = validateFee(input.fee);

    const executedAt = input.executedAt === undefined
      ? this.now()
      : new Date(input.executedAt);
    if (!Number.isFinite(executedAt.getTime()) || executedAt.getTime() > this.now().getTime()) {
      throw new InvalidTradeRequestError("Execution time is invalid or in the future.");
    }

    const position = portfolio.positions.find((candidate) => candidate.asset.id === input.assetId);
    if (!position) {
      throw new TradeAssetNotInPortfolioError();
    }

    const assetCurrencyCode = position.asset.currency.code;
    const portfolioCurrencyCode = portfolio.baseCurrency.code;
    const costAssetScaled = scaledMul(quantityScaled, priceScaled) + feeScaled;

    const rate = assetCurrencyCode === portfolioCurrencyCode
      ? null
      : await this.currencyRateService.resolveRate(
          assetCurrencyCode,
          portfolioCurrencyCode,
          executedAt.toISOString().slice(0, 10)
        );
    if (assetCurrencyCode !== portfolioCurrencyCode && !rate) {
      throw new MissingExchangeRateError();
    }
    const settledScaled = rate === null
      ? costAssetScaled
      : scaledMul(costAssetScaled, parseScaled(rate.rate));
    const settledAmount = scaledToString(settledScaled);

    if (input.side === "BUY") {
      const investedScaled = parseScaled(portfolio.investedAmount);
      if (scaledCompare(investedScaled, settledScaled) < 0) {
        throw new InsufficientInvestedAmountError();
      }
    } else {
      const holdingScaled = parseScaled(position.quantity);
      if (scaledCompare(holdingScaled, quantityScaled) <= 0) {
        throw new InsufficientPositionQuantityError();
      }
    }

    let realizedProfitLoss: string | undefined;
    if (input.side === "SELL") {
      const costAssetScaled = scaledMul(quantityScaled, parseScaled(position.purchasePrice));
      const costPortfolioScaled = rate === null
        ? costAssetScaled
        : scaledMul(costAssetScaled, parseScaled(rate.rate));
      realizedProfitLoss = scaledToString(settledScaled - costPortfolioScaled);
    }

    return this.tradeRepository.executeTrade({
      portfolioId: portfolio.id,
      positionId: position.id,
      assetId: position.asset.id,
      side: input.side,
      quantity: input.quantity,
      price: input.price,
      fee: input.fee ?? "0",
      assetCurrencyCode,
      portfolioCurrencyCode,
      settledAmount,
      realizedProfitLoss,
      fx: rate === null
        ? undefined
        : {
            rate: rate.rate,
            rateDate: rate.rateDate,
            source: rate.source,
            direction: rate.direction
          },
      executedAt
    });
  }

  async list(
    userId: string,
    portfolioId: string,
    options: { limit?: number; cursor?: string }
  ): Promise<TradePage> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    const limit = options.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > maximumListLimit) {
      throw new InvalidTradeRequestError("Invalid trade list limit.");
    }
    return this.tradeRepository.listTrades(portfolio.id, { limit, cursor: options.cursor });
  }

  async exportCsv(userId: string, portfolioId: string): Promise<string> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    const header = [
      "id", "side", "assetId", "ticker", "quantity", "price", "fee",
      "currencyCode", "settledAmount", "portfolioCurrencyCode",
      "fxRate", "fxRateDate", "fxSource", "fxDirection", "executedAt"
    ];
    const lines = [header.join(",")];
    let cursor: string | undefined;
    let exported = 0;
    const maximumExport = 5_000;
    do {
      const page = await this.tradeRepository.listTrades(portfolio.id, {
        limit: maximumListLimit,
        cursor
      });
      for (const trade of page.items) {
        const cells = [
          trade.id,
          trade.side,
          trade.assetId,
          trade.asset.ticker,
          trade.quantity,
          trade.price,
          trade.fee,
          trade.currencyCode,
          trade.settledAmount,
          trade.portfolioCurrencyCode,
          trade.fxRate ?? "",
          trade.fxRateDate ?? "",
          trade.fxSource ?? "",
          trade.fxDirection ?? "",
          trade.executedAt
        ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
        lines.push(cells.join(","));
        exported += 1;
        if (exported >= maximumExport) {
          break;
        }
      }
      cursor = page.nextCursor;
    } while (cursor && exported < maximumExport);
    return `${lines.join("\r\n")}\r\n`;
  }
}
