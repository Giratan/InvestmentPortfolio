import type {
  CreatePortfolioInput,
  PortfolioView,
  PortfolioWriteInput
} from "../portfolio/PortfolioTypes.js";

export interface PortfolioRepository {
  create(input: CreatePortfolioInput): Promise<PortfolioView>;
  findOwnedBy(userId: string, portfolioId: string): Promise<PortfolioView | null>;
  listOwnedBy(userId: string): Promise<readonly PortfolioView[]>;
  updateOwnedBy(
    userId: string,
    portfolioId: string,
    input: PortfolioWriteInput
  ): Promise<PortfolioView>;
  softDeleteOwnedBy(userId: string, portfolioId: string): Promise<boolean>;
}
