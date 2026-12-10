export type CatalogAssetType = "STOCK" | "BOND" | "ETF" | "FUND" | "OTHER";

export interface AssetTypeView {
  id: string;
  name: CatalogAssetType;
}

export interface CurrencyView {
  id: string;
  code: string;
  name: string;
}

export interface SectorView {
  id: string;
  name: string;
}

export interface AssetView {
  id: string;
  ticker: string;
  name: string;
  externalCode: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  assetType: AssetTypeView;
  currency: CurrencyView;
  sector: SectorView | null;
}

export interface CreateCurrencyInput {
  code: string;
  name: string;
}

export interface CreateSectorInput {
  name: string;
}

export interface CreateAssetInput {
  ticker: string;
  name: string;
  externalCode?: string;
  assetType: CatalogAssetType;
  currencyId: string;
  sectorId?: string;
}

export interface ListAssetsQuery {
  search?: string;
  includeInactive: boolean;
  limit: number;
  cursor?: string;
}
