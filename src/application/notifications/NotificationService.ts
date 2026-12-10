import type { NotificationRepository } from "../ports/NotificationRepository.js";
import type { CorporateActionService } from "../corporateActions/CorporateActionService.js";
import type { PortfolioRepository } from "../ports/PortfolioRepository.js";
import type {
  NotificationInput,
  NotificationPage,
  NotificationView
} from "./NotificationTypes.js";
import { NotificationNotFoundError } from "./NotificationErrors.js";

const maximumLimit = 100;
const dividendWindowDays = 14;

export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly corporateActionService: CorporateActionService,
    private readonly portfolioRepository: PortfolioRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async list(userId: string, options: { limit?: number; unreadOnly?: boolean }): Promise<NotificationPage> {
    const limit = options.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > maximumLimit) {
      return { items: [], unreadCount: await this.repository.unreadCount(userId) };
    }
    return this.repository.listForUser(userId, { limit, unreadOnly: options.unreadOnly });
  }

  async markRead(userId: string, notificationId: string): Promise<NotificationView> {
    const marked = await this.repository.markRead(userId, notificationId);
    if (!marked) {
      throw new NotificationNotFoundError();
    }
    return marked;
  }

  async markAllRead(userId: string): Promise<{ markedCount: number }> {
    return { markedCount: await this.repository.markAllRead(userId) };
  }

  async notify(input: NotificationInput): Promise<NotificationView | null> {
    return this.repository.create(input);
  }

  async generateLazy(userId: string): Promise<number> {
    const today = this.now().toISOString().slice(0, 10);
    const horizonDate = new Date(this.now().getTime() + dividendWindowDays * 86_400_000)
      .toISOString().slice(0, 10);
    const portfolios = await this.portfolioRepository.listOwnedBy(userId);
    let generated = 0;
    for (const portfolio of portfolios) {
      const dividends = await this.corporateActionService.portfolioDividends(userId, portfolio.id);
      for (const position of dividends.positions) {
        for (const upcoming of position.upcomingDividends) {
          if (upcoming.exDate < today || upcoming.exDate > horizonDate) {
            continue;
          }
          const created = await this.repository.create({
            userId,
            type: "DIVIDEND_UPCOMING",
            title: `Dividend upcoming: ${position.ticker}`,
            body: `${position.ticker} goes ex-dividend on ${upcoming.exDate}. Expected amount per share: ${upcoming.amountPerShare} ${position.currencyCode}.`,
            entityType: "Portfolio",
            entityId: portfolio.id,
            dedupeKey: `dividend:${upcoming.id}:${userId}`
          });
          if (created) {
            generated += 1;
          }
        }
      }
    }
    return generated;
  }
}
