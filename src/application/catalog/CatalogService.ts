import type { CatalogRepository } from "../ports/CatalogRepository.js";
import type {
  AssetTypeView,
  AssetView,
  CreateAssetInput,
  CreateCurrencyInput,
  CreateSectorInput,
  CurrencyView,
  ListAssetsQuery,
  SectorView
} from "./CatalogTypes.js";

export class CatalogService {
  constructor(private readonly catalog: CatalogRepository) {}

  listAssetTypes(): Promise<readonly AssetTypeView[]> {
    return this.catalog.listAssetTypes();
  }

  listCurrencies(): Promise<readonly CurrencyView[]> {
    return this.catalog.listCurrencies();
  }

  createCurrency(input: CreateCurrencyInput): Promise<CurrencyView> {
    return this.catalog.createCurrency({
      code: input.code.trim().toUpperCase(),
      name: input.name.trim()
    });
  }

  listSectors(): Promise<readonly SectorView[]> {
    return this.catalog.listSectors();
  }

  createSector(input: CreateSectorInput): Promise<SectorView> {
    return this.catalog.createSector({ name: input.name.trim() });
  }

  listAssets(query: ListAssetsQuery): Promise<readonly AssetView[]> {
    return this.catalog.listAssets(query);
  }

  createAsset(input: CreateAssetInput): Promise<AssetView> {
    return this.catalog.createAsset({
      ...input,
      ticker: input.ticker.trim().toUpperCase(),
      name: input.name.trim(),
      externalCode: input.externalCode?.trim() || undefined
    });
  }

  setAssetActive(assetId: string, isActive: boolean): Promise<AssetView> {
    return this.catalog.setAssetActive(assetId, isActive);
  }
}
