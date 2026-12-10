import type { PortfolioValuationService } from "./PortfolioValuationService.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import {
  parseScaled,
  scaledDiv,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";
import type { RebalancePlan, RebalanceSuggestion } from "./RebalanceTypes.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";

const hundredScaled = parseScaled("100");
const driftThreshold = parseScaled("0.0001");

export class RebalanceService {
  constructor(
    private readonly portfolioRepository: PortfolioRepository,
    private readonly valuationService: PortfolioValuationService
  ) {}

  async plan(userId: string, portfolioId: string): Promise<RebalancePlan> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    const valuation = await this.valuationService.getValuation(userId, portfolioId);
    const totalMarket = parseScaled(valuation.totals.marketValuePortfolioCurrency);
    if (totalMarket <= 0n) {
      return {
        portfolioId: portfolio.id,
        portfolioCurrencyCode: valuation.portfolioCurrencyCode,
        totalMarketValuePortfolioCurrency: valuation.totals.marketValuePortfolioCurrency,
        cashBalancePortfolioCurrency: valuation.investedAmount,
        suggestions: []
      };
    }

    const valuationByAsset = new Map(
      valuation.positions.map((position) => [position.assetId, position])
    );

    const suggestions: RebalanceSuggestion[] = [];
    for (const position of portfolio.positions) {
      const valued = valuationByAsset.get(position.asset.id);
      const marketValue = valued?.marketValuePortfolioCurrency;
      if (!marketValue) {
        continue;
      }
      const marketScaled = parseScaled(marketValue);
      const currentWeightScaled = scaledDiv(marketScaled, totalMarket);
      const targetWeightScaled = scaledDiv(parseScaled(position.weight), hundredScaled);
      const driftScaled = currentWeightScaled - targetWeightScaled;
      const driftAbs = driftScaled < 0n ? -driftScaled : driftScaled;

      let side: "BUY" | "SELL" | "HOLD" = "HOLD";
      let quantityDelta = 0n;
      let amountDelta = 0n;
      if (driftAbs > driftThreshold) {
        const deltaValue = driftScaled < 0n ? -driftScaled : driftScaled;
        const valueToTrade = scaledMul(totalMarket, deltaValue);
        const quantity = parseScaled(position.quantity);
        const unitValuePortfolio = scaledDiv(marketScaled, quantity);
        if (unitValuePortfolio > 0n) {
          quantityDelta = scaledDiv(valueToTrade, unitValuePortfolio);
          amountDelta = valueToTrade;
          side = driftScaled < 0n ? "BUY" : "SELL";
        }
      }

      suggestions.push({
        positionId: position.id,
        assetId: position.asset.id,
        ticker: position.asset.ticker,
        name: position.asset.name,
        currencyCode: position.asset.currency.code,
        currentWeight: scaledToString(currentWeightScaled),
        targetWeight: scaledToString(targetWeightScaled),
        drift: scaledToString(driftScaled),
        suggestedSide: side,
        suggestedQuantity: side === "HOLD" ? "0" : scaledToString(quantityDelta),
        estimatedAmountPortfolioCurrency: scaledToString(amountDelta)
      });
    }

    return {
      portfolioId: portfolio.id,
      portfolioCurrencyCode: valuation.portfolioCurrencyCode,
      totalMarketValuePortfolioCurrency: valuation.totals.marketValuePortfolioCurrency,
      cashBalancePortfolioCurrency: valuation.investedAmount,
      suggestions
    };
  }
}
