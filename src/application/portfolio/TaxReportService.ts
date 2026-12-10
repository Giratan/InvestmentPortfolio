import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { PortfolioTradeRepository } from "../ports/PortfolioTradeRepository.js";
import type { CorporateActionRepository } from "../ports/CorporateActionRepository.js";
import type { AccountRepository } from "../ports/AccountRepository.js";
import type { CurrencyRateService } from "../currencyRates/CurrencyRateService.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";
import { InvalidTradeRequestError } from "./PortfolioTradeErrors.js";
import { parseScaled, scaledMul, scaledToString } from "../shared/scaledDecimal.js";
import type { TaxReport, TaxReportDividend, TaxReportTrade } from "./TaxReportTypes.js";

const maximumRows = 5_000;

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export class TaxReportService {
  constructor(
    private readonly portfolioRepository: PortfolioRepository,
    private readonly tradeRepository: PortfolioTradeRepository,
    private readonly corporateActionRepository: CorporateActionRepository,
    private readonly accountRepository: AccountRepository,
    private readonly currencyRateService: CurrencyRateService,
    private readonly now: () => Date = () => new Date()
  ) {}

  async report(
    userId: string,
    portfolioId: string,
    options: { from?: string; through?: string }
  ): Promise<TaxReport> {
    const { from, through } = this.validatePeriod(options);
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }

    const trades = await this.tradeRepository.listTradesForPeriod(portfolio.id, {
      from,
      through,
      limit: maximumRows + 1
    });
    const truncated = trades.length > maximumRows;
    const periodTrades = trades.slice(0, maximumRows);

    const assetIds = [...new Set(portfolio.positions.map((position) => position.asset.id))];
    const actions = assetIds.length === 0
      ? []
      : await this.corporateActionRepository.listForAssets(assetIds, {
          from,
          through,
          types: ["DIVIDEND"]
        });

    const positionByAsset = new Map(
      portfolio.positions.map((position) => [position.asset.id, position])
    );
    const dividends: TaxReportDividend[] = [];
    let dividendIncome = 0n;
    for (const action of actions) {
      if (action.type !== "DIVIDEND" || action.amountPerShare === undefined) {
        continue;
      }
      const position = positionByAsset.get(action.assetId);
      if (!position) {
        continue;
      }
      const quantityScaled = parseScaled(position.quantity);
      const perShareScaled = parseScaled(action.amountPerShare);
      const expectedAsset = scaledMul(quantityScaled, perShareScaled);
      let expectedPortfolio: string | undefined;
      if (position.asset.currency.code !== portfolio.baseCurrency.code) {
        const rate = await this.currencyRateService.resolveRate(
          position.asset.currency.code,
          portfolio.baseCurrency.code,
          action.exDate
        );
        if (rate) {
          expectedPortfolio = scaledToString(scaledMul(expectedAsset, parseScaled(rate.rate)));
          dividendIncome += parseScaled(expectedPortfolio);
        }
      } else {
        expectedPortfolio = scaledToString(expectedAsset);
        dividendIncome = dividendIncome + expectedAsset;
      }
      dividends.push({
        corporateActionId: action.id,
        ticker: position.asset.ticker,
        assetName: position.asset.name,
        exDate: action.exDate,
        payDate: action.payDate,
        amountPerShare: action.amountPerShare,
        quantity: position.quantity,
        expectedAmountAssetCurrency: scaledToString(expectedAsset),
        expectedAmountPortfolioCurrency: expectedPortfolio
      });
    }

    const cashFlows = await this.listCashFlows(userId, portfolio.id, from, through);

    let buySettled = 0n;
    let sellSettled = 0n;
    let totalFees = 0n;
    let realized = 0n;
    const tradeRows: TaxReportTrade[] = periodTrades.map((trade) => {
      const settled = parseScaled(trade.settledAmount);
      const fee = parseScaled(trade.fee);
      if (trade.side === "BUY") {
        buySettled = buySettled + settled;
      } else {
        sellSettled = sellSettled + settled;
      }
      totalFees = totalFees + fee;
      if (trade.realizedProfitLoss !== undefined) {
        realized += parseScaled(trade.realizedProfitLoss);
      }
      return {
        id: trade.id,
        executedAt: trade.executedAt,
        side: trade.side,
        ticker: trade.asset.ticker,
        assetName: trade.asset.name,
        quantity: trade.quantity,
        price: trade.price,
        fee: trade.fee,
        currencyCode: trade.currencyCode,
        settledAmount: trade.settledAmount,
        realizedProfitLoss: trade.realizedProfitLoss,
        fxRate: trade.fxRate,
        fxRateDate: trade.fxRateDate,
        fxSource: trade.fxSource,
        fxDirection: trade.fxDirection
      };
    });

    return {
      portfolioId: portfolio.id,
      portfolioName: portfolio.name,
      portfolioCurrencyCode: portfolio.baseCurrency.code,
      from,
      through,
      trades: tradeRows,
      dividends,
      cashFlows,
      totals: {
        tradesCount: tradeRows.length,
        buySettledAmount: scaledToString(buySettled),
        sellSettledAmount: scaledToString(sellSettled),
        totalFees: scaledToString(totalFees),
        realizedProfitLoss: scaledToString(realized),
        dividendIncomePortfolioCurrency: scaledToString(dividendIncome)
      },
      truncated
    };
  }

  async exportCsv(
    userId: string,
    portfolioId: string,
    options: { from?: string; through?: string }
  ): Promise<string> {
    const report = await this.report(userId, portfolioId, options);
    const header = [
      "executedAt", "side", "ticker", "assetName", "quantity", "price", "fee",
      "currencyCode", "settledAmount", "realizedProfitLoss",
      "fxRate", "fxRateDate", "fxSource", "fxDirection"
    ];
    const lines = [header.join(",")];
    for (const trade of report.trades) {
      const cells = [
        trade.executedAt,
        trade.side,
        trade.ticker,
        trade.assetName,
        trade.quantity,
        trade.price,
        trade.fee,
        trade.currencyCode,
        trade.settledAmount,
        trade.realizedProfitLoss ?? "",
        trade.fxRate ?? "",
        trade.fxRateDate ?? "",
        trade.fxSource ?? "",
        trade.fxDirection ?? ""
      ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
      lines.push(cells.join(","));
    }
    return `${lines.join("\r\n")}\r\n`;
  }

  private validatePeriod(options: { from?: string; through?: string }): {
    from?: string;
    through: string;
  } {
    const from = options.from;
    const through = options.through ?? this.now().toISOString().slice(0, 10);
    if (from !== undefined && !isValidDate(from)) {
      throw new InvalidTradeRequestError("Invalid report start date.");
    }
    if (!isValidDate(through) || (from !== undefined && from > through)) {
      throw new InvalidTradeRequestError("Invalid report period.");
    }
    return { from, through };
  }

  private async listCashFlows(
    userId: string,
    portfolioId: string,
    from: string | undefined,
    through: string
  ): Promise<TaxReport["cashFlows"]> {
    const account = await this.accountRepository.findByUserId(userId);
    if (!account) {
      return [];
    }
    const flows = [];
    let cursor: string | undefined;
    const throughTime = new Date(`${through}T23:59:59.999Z`).getTime();
    do {
      const page = await this.accountRepository.listTransactions(account.id, {
        limit: 200,
        cursor
      });
      for (const transaction of page.items) {
        if (transaction.portfolioId !== portfolioId) {
          continue;
        }
        if (transaction.type !== "PORTFOLIO_INVEST" && transaction.type !== "PORTFOLIO_PAYOUT") {
          continue;
        }
        const created = new Date(transaction.createdAt).getTime();
        if (created > throughTime || (from !== undefined && transaction.createdAt.slice(0, 10) < from)) {
          continue;
        }
        flows.push({
          id: transaction.id,
          type: transaction.type,
          amount: transaction.amount,
          currencyCode: transaction.currencyCode,
          createdAt: transaction.createdAt,
          fxAmount: transaction.fx?.amount,
          fxCurrencyCode: transaction.fx?.currencyCode,
          fxRate: transaction.fx?.rate
        });
        if (flows.length >= maximumRows) {
          return flows;
        }
      }
      cursor = page.nextCursor;
    } while (cursor);
    return flows;
  }
}
