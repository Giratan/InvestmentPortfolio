import { Prisma, PrismaClient } from "@prisma/client";
import {
  CatalogCursorNotFoundError,
  CatalogReferenceNotFoundError,
  DuplicateCatalogEntryError
} from "../../application/catalog/CatalogErrors.js";
import type { CatalogRepository } from "../../application/ports/CatalogRepository.js";
import type {
  AssetTypeView,
  AssetView,
  CreateAssetInput,
  CreateCurrencyInput,
  CreateSectorInput,
  CurrencyView,
  ListAssetsQuery,
  SectorView
} from "../../application/catalog/CatalogTypes.js";

const assetSelection = {
  id: true,
  ticker: true,
  name: true,
  externalCode: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  assetType: { select: { id: true, name: true } },
  currency: { select: { id: true, code: true, name: true } },
  sector: { select: { id: true, name: true } }
} satisfies Prisma.AssetSelect;

export class PrismaCatalogRepository implements CatalogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listAssetTypes(): Promise<readonly AssetTypeView[]> {
    return this.prisma.assetType.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" }
    });
  }

  listCurrencies(): Promise<readonly CurrencyView[]> {
    return this.prisma.currency.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" }
    });
  }

  async createCurrency(input: CreateCurrencyInput): Promise<CurrencyView> {
    try {
      return await this.prisma.currency.create({
        data: input,
        select: { id: true, code: true, name: true }
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new DuplicateCatalogEntryError();
      }

      throw error;
    }
  }

  listSectors(): Promise<readonly SectorView[]> {
    return this.prisma.sector.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" }
    });
  }

  async createSector(input: CreateSectorInput): Promise<SectorView> {
    try {
      return await this.prisma.sector.create({
        data: input,
        select: { id: true, name: true }
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new DuplicateCatalogEntryError();
      }

      throw error;
    }
  }

  async listAssets(query: ListAssetsQuery): Promise<readonly AssetView[]> {
    if (query.cursor) {
      const cursorExists = await this.prisma.asset.findUnique({
        where: { id: query.cursor },
        select: { id: true }
      });
      if (!cursorExists) {
        throw new CatalogCursorNotFoundError();
      }
    }

    try {
      return await this.prisma.asset.findMany({
        where: {
          ...(query.includeInactive ? {} : { isActive: true }),
          ...(query.search
            ? {
                OR: [
                  { ticker: { contains: query.search } },
                  { name: { contains: query.search } }
                ]
              }
            : {})
        },
        take: query.limit,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
        orderBy: [{ ticker: "asc" }, { id: "asc" }],
        select: assetSelection
      });
    } catch (error) {
      if (query.cursor && this.isMissingRecord(error)) {
        throw new CatalogCursorNotFoundError();
      }

      throw error;
    }
  }

  async findAssetById(assetId: string): Promise<AssetView | null> {
    return this.prisma.asset.findUnique({
      where: { id: assetId },
      select: assetSelection
    });
  }

  async createAsset(input: CreateAssetInput): Promise<AssetView> {
    try {
      return await this.prisma.asset.create({
        data: {
          ticker: input.ticker,
          name: input.name,
          externalCode: input.externalCode,
          assetType: { connect: { name: input.assetType } },
          currency: { connect: { id: input.currencyId } },
          sector: input.sectorId ? { connect: { id: input.sectorId } } : undefined
        },
        select: assetSelection
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new DuplicateCatalogEntryError();
      }
      if (this.isMissingRecord(error)) {
        throw new CatalogReferenceNotFoundError();
      }

      throw error;
    }
  }

  async setAssetActive(assetId: string, isActive: boolean): Promise<AssetView> {
    try {
      return await this.prisma.asset.update({
        where: { id: assetId },
        data: { isActive },
        select: assetSelection
      });
    } catch (error) {
      if (this.isMissingRecord(error)) {
        throw new CatalogReferenceNotFoundError();
      }

      throw error;
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
  }

  private isMissingRecord(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
  }
}
