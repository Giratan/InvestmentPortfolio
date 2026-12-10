import type { MarketDataPollingService } from "./MarketDataPollingService.js";

const schedulerCheckMilliseconds = 5_000;

export class MarketDataPollingWorker {
  private timer: NodeJS.Timeout | null = null;
  private currentRun: Promise<void> | null = null;

  constructor(
    private readonly pollingService: MarketDataPollingService,
    private readonly onRunError: (error: unknown) => void = () => undefined
  ) {}

  start(): void {
    if (this.timer) {
      return;
    }

    this.timer = setInterval(() => this.runDueProviders(), schedulerCheckMilliseconds);
    this.timer.unref();
    this.runDueProviders();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.currentRun;
  }

  private runDueProviders(): void {
    if (this.currentRun) {
      return;
    }

    this.currentRun = this.pollingService.runDueProviders()
      .catch((error: unknown) => {
        this.onRunError(error);
      })
      .finally(() => {
        this.currentRun = null;
      });
  }
}
