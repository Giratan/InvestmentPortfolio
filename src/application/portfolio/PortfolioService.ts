import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import {
  InvalidPortfolioDataError,
  PortfolioNotFoundError
} from "./PortfolioErrors.js";
import type {
  CreatePortfolioInput,
  PortfolioView,
  PortfolioWriteInput
} from "./PortfolioTypes.js";

const maximumPositions = 100;
const decimalPattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/;
const weightPattern = /^(?:0|[1-9]\d{0,2})(?:\.\d{1,4})?$/;
const weightScale = 10_000n;
const requiredWeightTotal = 100n * weightScale;

function parseWeight(value: string): bigint {
  if (!weightPattern.test(value)) {
    throw new InvalidPortfolioDataError();
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * weightScale + BigInt(fraction.padEnd(4, "0"));
}

function validateWriteInput(input: PortfolioWriteInput): PortfolioWriteInput {
  const name = input.name.trim();
  const baseCurrencyId = input.baseCurrencyId.trim();
  if (
    !name ||
    name.length > 191 ||
    !baseCurrencyId ||
    input.positions.length < 1 ||
    input.positions.length > maximumPositions
  ) {
    throw new InvalidPortfolioDataError();
  }

  const seenAssetIds = new Set<string>();
  let totalWeight = 0n;
  for (const position of input.positions) {
    const assetId = position.assetId.trim();
    if (
      !assetId ||
      seenAssetIds.has(assetId) ||
      !decimalPattern.test(position.quantity) ||
      BigInt(position.quantity.replace(".", "")) === 0n ||
      !decimalPattern.test(position.purchasePrice) ||
      BigInt(position.purchasePrice.replace(".", "")) === 0n ||
      (position.acquiredAt && !Number.isFinite(position.acquiredAt.getTime()))
    ) {
      throw new InvalidPortfolioDataError();
    }

    seenAssetIds.add(assetId);
    const weight = parseWeight(position.weight);
    if (weight === 0n) {
      throw new InvalidPortfolioDataError();
    }
    totalWeight += weight;
  }

  if (totalWeight !== requiredWeightTotal) {
    throw new InvalidPortfolioDataError();
  }

  return {
    name,
    baseCurrencyId,
    positions: input.positions.map((position) => ({
      ...position,
      assetId: position.assetId.trim()
    }))
  };
}

export class PortfolioService {
  constructor(private readonly portfolios: PortfolioRepository) {}

  create(input: CreatePortfolioInput): Promise<PortfolioView> {
    const writeInput = validateWriteInput(input);
    return this.portfolios.create({ ...writeInput, userId: input.userId });
  }

  listOwnedBy(userId: string): Promise<readonly PortfolioView[]> {
    return this.portfolios.listOwnedBy(userId);
  }

  async findOwnedBy(userId: string, portfolioId: string): Promise<PortfolioView> {
    const portfolio = await this.portfolios.findOwnedBy(userId, portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError();
    }
    return portfolio;
  }

  updateOwnedBy(
    userId: string,
    portfolioId: string,
    input: PortfolioWriteInput
  ): Promise<PortfolioView> {
    return this.portfolios.updateOwnedBy(
      userId,
      portfolioId,
      validateWriteInput(input)
    );
  }

  async softDeleteOwnedBy(userId: string, portfolioId: string): Promise<void> {
    if (!await this.portfolios.softDeleteOwnedBy(userId, portfolioId)) {
      throw new PortfolioNotFoundError();
    }
  }
}
