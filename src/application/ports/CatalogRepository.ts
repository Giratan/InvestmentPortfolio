import type {
  AssetTypeView,
  AssetView,
  CreateAssetInput,
  CreateCurrencyInput,
  CreateSectorInput,
  CurrencyView,
  ListAssetsQuery,
  SectorView
} from "../catalog/CatalogTypes.js";

export interface CatalogRepository {
  listAssetTypes(): Promise<readonly AssetTypeView[]>;
  listCurrencies(): Promise<readonly CurrencyView[]>;
  createCurrency(input: CreateCurrencyInput): Promise<CurrencyView>;
  listSectors(): Promise<readonly SectorView[]>;
  createSector(input: CreateSectorInput): Promise<SectorView>;
  listAssets(query: ListAssetsQuery): Promise<readonly AssetView[]>;
  findAssetById(assetId: string): Promise<AssetView | null>;
  createAsset(input: CreateAssetInput): Promise<AssetView>;
  setAssetActive(assetId: string, isActive: boolean): Promise<AssetView>;
}
