import type { PortfolioValuationService } from "./PortfolioValuationService.js";
import type { BenchmarkRateService } from "../benchmarkRates/BenchmarkRateService.js";
import {
  parseScaled,
  scaledDiv,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";

export interface BenchmarkComparison {
  portfolioId: string;
  portfolioCurrencyCode: string;
  investedAmount: string;
  marketValuePortfolioCurrency: string;
  unrealizedReturnPercent?: string;
  benchmark?: {
    currencyCode: string;
    sourceCode: string;
    annualRatePercent: string;
    latestObservationDate?: string;
  };
  spreadPercent?: string;
}

export class BenchmarkComparisonService {
  constructor(
    private readonly valuationService: PortfolioValuationService,
    private readonly benchmarkRateService: BenchmarkRateService,
    private readonly now: () => Date = () => new Date()
  ) {}

  async compare(userId: string, portfolioId: string): Promise<BenchmarkComparison> {
    const valuation = await this.valuationService.getValuation(userId, portfolioId);
    const currency = valuation.portfolioCurrencyCode;
    const result: BenchmarkComparison = {
      portfolioId: valuation.portfolioId,
      portfolioCurrencyCode: currency,
      investedAmount: valuation.investedAmount,
      marketValuePortfolioCurrency: valuation.totals.marketValuePortfolioCurrency
    };

    const costBasis = parseScaled(valuation.totals.costBasisPortfolioCurrency);
    if (costBasis > 0n) {
      const market = parseScaled(valuation.totals.marketValuePortfolioCurrency);
      const pnl = market - costBasis;
      result.unrealizedReturnPercent = scaledToString(
        scaledMul(scaledDiv(pnl, costBasis), parseScaled("100"))
      );
    }

    if (currency !== "RUB" && currency !== "USD" && currency !== "EUR") {
      return result;
    }
    try {
      const through = this.now().toISOString().slice(0, 10);
      const from = new Date(this.now().getTime() - 400 * 86_400_000).toISOString().slice(0, 10);
      const page = await this.benchmarkRateService.list(currency, { from, through });
      const latest = page.items[page.items.length - 1];
      if (!latest) {
        return result;
      }
      result.benchmark = {
        currencyCode: currency,
        sourceCode: latest.sourceCode,
        annualRatePercent: latest.annualRatePercent,
        latestObservationDate: latest.effectiveDate
      };
      if (result.unrealizedReturnPercent !== undefined) {
        result.spreadPercent = scaledToString(
          parseScaled(result.unrealizedReturnPercent) - parseScaled(latest.annualRatePercent)
        );
      }
    } catch {
      // benchmark rates unavailable — return portfolio figures only
    }
    return result;
  }
}
