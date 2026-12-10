-- AlterTable
ALTER TABLE `marketdatasource` ADD COLUMN `consecutiveFailures` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `lastErrorCode` VARCHAR(32) NULL,
    ADD COLUMN `lastPolledAt` DATETIME(3) NULL,
    ADD COLUMN `lastSucceededAt` DATETIME(3) NULL,
    ADD COLUMN `nextPollAt` DATETIME(3) NULL,
    ADD COLUMN `pollLeaseUntil` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `MarketDataSource_type_isEnabled_nextPollAt_idx` ON `MarketDataSource`(`type`, `isEnabled`, `nextPollAt`);
