import type {
  CorporateActionInput,
  CorporateActionListFilter,
  CorporateActionPage,
  CorporateActionView
} from "../corporateActions/CorporateActionTypes.js";

export interface CorporateActionRepository {
  create(input: CorporateActionInput & { source: string }): Promise<CorporateActionView>;
  findById(id: string): Promise<CorporateActionView | null>;
  delete(id: string): Promise<boolean>;
  list(filter: CorporateActionListFilter): Promise<CorporateActionPage>;
  listForAssets(
    assetIds: readonly string[],
    options: { from?: string; through?: string; types?: readonly string[] }
  ): Promise<readonly CorporateActionView[]>;
}
