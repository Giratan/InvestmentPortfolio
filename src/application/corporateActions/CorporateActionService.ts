import type { CorporateActionRepository } from "../ports/CorporateActionRepository.js";
import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type { CurrencyRateService } from "../currencyRates/CurrencyRateService.js";
import {
  isValidAmount,
  parseScaled,
  scaledDiv,
  scaledMul,
  scaledToString
} from "../shared/scaledDecimal.js";
import {
  CorporateActionAssetNotFoundError,
  CorporateActionNotFoundError,
  InvalidCorporateActionError
} from "./CorporateActionErrors.js";
import type {
  CorporateActionInput,
  CorporateActionListFilter,
  CorporateActionPage,
  CorporateActionView,
  PortfolioDividends
} from "./CorporateActionTypes.js";
import { PortfolioNotFoundError } from "../portfolio/PortfolioErrors.js";

const maximumAmount = "1000000";
const maximumRatio = "1000";
const maximumListLimit = 500;
const upcomingWindowDays = 365;

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateAmountField(value: string, maximum: string, field: string): void {
  if (!isValidAmount(value) || parseScaled(value) <= 0n || parseScaled(value) > parseScaled(maximum)) {
    throw new InvalidCorporateActionError(`${field} is out of range.`);
  }
}

export class CorporateActionService {
  constructor(
    private readonly repository: CorporateActionRepository,
    private readonly portfolioRepository: PortfolioRepository,
    private readonly currencyRateService: CurrencyRateService,
    private readonly catalogRepository: CatalogRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async create(input: CorporateActionInput): Promise<CorporateActionView> {
    if (input.type !== "DIVIDEND" && input.type !== "SPLIT") {
      throw new InvalidCorporateActionError("Type must be DIVIDEND or SPLIT.");
    }
    if (!isValidDate(input.exDate)) {
      throw new InvalidCorporateActionError("Ex-date is invalid.");
    }
    if (input.payDate !== undefined && (!isValidDate(input.payDate) || input.payDate < input.exDate)) {
      throw new InvalidCorporateActionError("Pay date is invalid or before the ex-date.");
    }
    if (input.type === "DIVIDEND") {
      if (input.amountPerShare === undefined) {
        throw new InvalidCorporateActionError("Dividend requires amountPerShare.");
      }
      validateAmountField(input.amountPerShare, maximumAmount, "Amount per share");
    } else {
      if (input.splitRatio === undefined) {
        throw new InvalidCorporateActionError("Split requires splitRatio.");
      }
      validateAmountField(input.splitRatio, maximumRatio, "Split ratio");
    }
    const asset = await this.catalogRepository.findAssetById(input.assetId);
    if (!asset || !asset.isActive) {
      throw new CorporateActionAssetNotFoundError();
    }
    return this.repository.create({ ...input, source: "MANUAL" });
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.repository.delete(id);
    if (!deleted) {
      throw new CorporateActionNotFoundError();
    }
  }

  async list(filter: CorporateActionListFilter): Promise<CorporateActionPage> {
    const limit = filter.limit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > maximumListLimit) {
      throw new InvalidCorporateActionError("Invalid limit.");
    }
    const normalized = { ...filter };
    if (filter.from !== undefined && !isValidDate(filter.from)) {
      throw new InvalidCorporateActionError("Invalid from date.");
    }
    if (filter.through !== undefined && !isValidDate(filter.through)) {
      throw new InvalidCorporateActionError("Invalid through date.");
    }
    normalized.limit = limit;
    return this.repository.list(normalized);
  }

  async portfolioDividends(userId: string, portfolioId: string): Promise<PortfolioDividends> {
    const portfolio = await this.portfolioRepository.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    const today = this.now().toISOString().slice(0, 10);
    const horizon = new Date(this.now().getTime() + upcomingWindowDays * 86_400_000)
      .toISOString().slice(0, 10);

    const assetIds = portfolio.positions.map((position) => position.asset.id);
    const actions = assetIds.length === 0
      ? []
      : await this.repository.listForAssets(assetIds, {
          from: "1970-01-01",
          through: horizon,
          types: ["DIVIDEND"]
        });
    const actionsByAsset = new Map<string, CorporateActionView[]>();
    for (const action of actions) {
      const list = actionsByAsset.get(action.assetId) ?? [];
      list.push(action);
      actionsByAsset.set(action.assetId, list);
    }

    const positions = [];
    for (const position of portfolio.positions) {
      const assetActions = (actionsByAsset.get(position.asset.id) ?? [])
        .filter((action) => action.type === "DIVIDEND" && action.amountPerShare !== undefined)
        .sort((left, right) => left.exDate.localeCompare(right.exDate));
      const upcoming = assetActions.filter((action) =>
        (action.payDate ?? action.exDate) >= today
      );
      const quantityScaled = parseScaled(position.quantity);
      const purchaseScaled = parseScaled(position.purchasePrice);

      const upcomingDividends = [];
      let annualDividendScaled = 0n;
      let annualIncomePortfolioScaled = 0n;
      const needsFx = position.asset.currency.code !== portfolio.baseCurrency.code;
      for (const action of upcoming) {
        const perShare = parseScaled(action.amountPerShare!);
        const expected = scaledMul(quantityScaled, perShare);
        let convertedScaled: bigint | null = null;
        if (needsFx) {
          const rate = await this.currencyRateService.resolveRate(
            position.asset.currency.code,
            portfolio.baseCurrency.code,
            action.exDate
          );
          if (rate) {
            convertedScaled = scaledMul(expected, parseScaled(rate.rate));
          }
        } else {
          convertedScaled = expected;
        }
        upcomingDividends.push({
          id: action.id,
          amountPerShare: action.amountPerShare!,
          exDate: action.exDate,
          payDate: action.payDate,
          expectedAmount: scaledToString(expected),
          expectedAmountPortfolioCurrency: convertedScaled === null
            ? undefined
            : scaledToString(convertedScaled)
        });
        if ((action.payDate ?? action.exDate) <= horizon) {
          annualDividendScaled += perShare;
          if (convertedScaled !== null) {
            annualIncomePortfolioScaled += convertedScaled;
          }
        }
      }

      const summary = {
        assetId: position.asset.id,
        ticker: position.asset.ticker,
        currencyCode: position.asset.currency.code,
        quantity: position.quantity,
        purchasePrice: position.purchasePrice,
        upcomingDividends
      };
      if (annualDividendScaled > 0n && purchaseScaled > 0n) {
        const yieldOnCost = scaledToString(
          scaledMul(scaledDiv(annualDividendScaled, purchaseScaled), parseScaled("100"))
        );
        positions.push({
          ...summary,
          annualDividendPerShare: scaledToString(annualDividendScaled),
          yieldOnCost,
          expectedAnnualIncomePortfolioCurrency: scaledToString(annualIncomePortfolioScaled)
        });
      } else {
        positions.push(summary);
      }
    }

    return {
      portfolioId: portfolio.id,
      portfolioCurrencyCode: portfolio.baseCurrency.code,
      positions
    };
  }
}
