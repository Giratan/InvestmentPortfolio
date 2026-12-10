import type { CurrencyRateService } from "../currencyRates/CurrencyRateService.js";
import type { HistoricalQuoteRepository } from "../ports/HistoricalQuoteRepository.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { PrivateHistoricalQuoteRepository } from "../ports/PrivateHistoricalQuoteRepository.js";
import type { LatestQuoteView } from "../quotes/QuoteTypes.js";
import {
  parseScaled,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";
import { PortfolioNotFoundError } from "./PortfolioErrors.js";
import type { PortfolioValuation, PortfolioValuationPosition } from "./PortfolioValuationTypes.js";

interface ResolvedQuote {
  quote: LatestQuoteView;
  source: "SHARED" | "PRIVATE";
}

export class PortfolioValuationService {
  constructor(
    private readonly portfolioRepository: PortfolioRepository,
    private readonly historicalQuoteRepository: HistoricalQuoteRepository,
    private readonly privateQuoteRepository: PrivateHistoricalQuoteRepository,
    private readonly currencyRateService: CurrencyRateService
  ) {}

  async getValuation(userId: string, portfolioId: string): Promise<PortfolioValuation> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }

    const assetIds = portfolio.positions.map((position) => position.asset.id);
    const [sharedQuotes, privateQuotes] = await Promise.all([
      this.historicalQuoteRepository.listLatestForAssets(assetIds),
      this.privateQuoteRepository.listLatestForUserAssets(userId, assetIds)
    ]);

    const quotesByAsset = new Map<string, ResolvedQuote>();
    for (const quote of sharedQuotes) {
      quotesByAsset.set(quote.assetId, { quote, source: "SHARED" });
    }
    for (const quote of privateQuotes) {
      const existing = quotesByAsset.get(quote.assetId);
      if (!existing || quote.tradeDate >= existing.quote.tradeDate) {
        quotesByAsset.set(quote.assetId, { quote, source: "PRIVATE" });
      }
    }

    const positions: PortfolioValuationPosition[] = [];
    const rateCache = new Map<
      string,
      Promise<{ rate: string; rateDate: string; source: string; direction: "DIRECT" | "INVERSE" } | null>
    >();
    const resolveRateCached = (
      from: string,
      to: string,
      onOrBefore: string
    ) => {
      const key = `${from}->${to}@${onOrBefore}`;
      let cached = rateCache.get(key);
      if (!cached) {
        cached = this.currencyRateService.resolveRate(from, to, onOrBefore);
        rateCache.set(key, cached);
      }
      return cached;
    };
    let marketValueTotal = 0n;
    let costBasisTotal = 0n;
    let unpriced = 0;

    for (const position of portfolio.positions) {
      const resolved = quotesByAsset.get(position.asset.id);
      const base: PortfolioValuationPosition = {
        positionId: position.id,
        assetId: position.asset.id,
        ticker: position.asset.ticker,
        name: position.asset.name,
        quantity: position.quantity,
        weight: position.weight,
        currencyCode: position.asset.currency.code
      };
      if (!resolved) {
        unpriced += 1;
        positions.push(base);
        continue;
      }

      const quantityScaled = parseScaled(position.quantity);
      const priceScaled = parseScaled(resolved.quote.closePrice);
      const costScaled = parseScaled(position.purchasePrice);
      const marketValueAsset = scaledMul(quantityScaled, priceScaled);
      const costBasisAsset = scaledMul(quantityScaled, costScaled);

      const assetCurrency = position.asset.currency.code;
      const portfolioCurrency = portfolio.baseCurrency.code;
      const needsFx = assetCurrency !== portfolioCurrency;
      const rate = needsFx
        ? await resolveRateCached(assetCurrency, portfolioCurrency, resolved.quote.tradeDate)
        : null;

      const marketValuePortfolio = rate === null && !needsFx
        ? marketValueAsset
        : rate
          ? scaledMul(marketValueAsset, parseScaled(rate.rate))
          : null;
      const costBasisPortfolio = rate === null && !needsFx
        ? costBasisAsset
        : rate
          ? scaledMul(costBasisAsset, parseScaled(rate.rate))
          : null;

      if (marketValuePortfolio === null || costBasisPortfolio === null) {
        unpriced += 1;
        positions.push({
          ...base,
          latestPrice: resolved.quote.closePrice,
          latestTradeDate: resolved.quote.tradeDate,
          priceSource: resolved.source
        });
        continue;
      }

      marketValueTotal += marketValuePortfolio;
      costBasisTotal += costBasisPortfolio;
      positions.push({
        ...base,
        latestPrice: resolved.quote.closePrice,
        latestTradeDate: resolved.quote.tradeDate,
        priceSource: resolved.source,
        marketValueAssetCurrency: scaledToString(marketValueAsset),
        marketValuePortfolioCurrency: scaledToString(marketValuePortfolio),
        costBasisPortfolioCurrency: scaledToString(costBasisPortfolio),
        unrealizedProfitLoss: scaledToString(marketValuePortfolio - costBasisPortfolio),
        fxRate: rate?.rate,
        fxRateDate: rate?.rateDate,
        fxSource: rate?.source,
        fxDirection: rate?.direction
      });
    }

    const investedScaled = parseScaled(portfolio.investedAmount);
    const totalPortfolioValue = investedScaled + marketValueTotal;

    return {
      portfolioId: portfolio.id,
      name: portfolio.name,
      portfolioCurrencyCode: portfolio.baseCurrency.code,
      investedAmount: portfolio.investedAmount,
      positions,
      unpricedPositions: unpriced,
      totals: {
        marketValuePortfolioCurrency: scaledToString(marketValueTotal),
        costBasisPortfolioCurrency: scaledToString(costBasisTotal),
        unrealizedProfitLoss: scaledToString(marketValueTotal - costBasisTotal),
        totalPortfolioValue: scaledToString(totalPortfolioValue)
      }
    };
  }
}
