-- CreateTable
CREATE TABLE `MarketDataSource` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `type` ENUM('ADMIN_IMPORT', 'PROVIDER') NOT NULL,
    `priority` INTEGER NOT NULL DEFAULT 100,
    `isEnabled` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MarketDataSource_code_key`(`code`),
    INDEX `MarketDataSource_isEnabled_priority_idx`(`isEnabled`, `priority`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Keep existing daily quotes and assign them to the administrator import source.
INSERT INTO `MarketDataSource`
    (`id`, `code`, `name`, `type`, `priority`, `isEnabled`, `createdAt`, `updatedAt`)
VALUES
    ('market-data-admin-import', 'ADMIN_IMPORT', 'Administrator import',
     'ADMIN_IMPORT', 100, true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));

-- Backfill before making sourceId required so existing quote history is preserved.
ALTER TABLE `Quote` ADD COLUMN `sourceId` VARCHAR(191) NULL;
UPDATE `Quote` SET `sourceId` = 'market-data-admin-import' WHERE `sourceId` IS NULL;
ALTER TABLE `Quote` MODIFY `sourceId` VARCHAR(191) NOT NULL;

-- CreateTable
CREATE TABLE `RealtimeQuote` (
    `id` VARCHAR(191) NOT NULL,
    `assetId` VARCHAR(191) NOT NULL,
    `sourceId` VARCHAR(191) NOT NULL,
    `observedAt` DATETIME(3) NOT NULL,
    `lastPrice` DECIMAL(24, 8) NOT NULL,
    `bidPrice` DECIMAL(24, 8) NULL,
    `askPrice` DECIMAL(24, 8) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `RealtimeQuote_assetId_observedAt_idx`(`assetId`, `observedAt`),
    INDEX `RealtimeQuote_sourceId_observedAt_idx`(`sourceId`, `observedAt`),
    UNIQUE INDEX `RealtimeQuote_assetId_sourceId_observedAt_key`(`assetId`, `sourceId`, `observedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Replace the single-source daily quote key with a source-aware key.
-- Keep an asset-leading index available for the existing Asset foreign key.
CREATE INDEX `Quote_assetId_tradeDate_idx` ON `Quote`(`assetId`, `tradeDate`);
DROP INDEX `Quote_assetId_tradeDate_key` ON `Quote`;
DROP INDEX `Quote_tradeDate_idx` ON `Quote`;
CREATE INDEX `Quote_sourceId_idx` ON `Quote`(`sourceId`);
CREATE UNIQUE INDEX `Quote_assetId_tradeDate_sourceId_key`
    ON `Quote`(`assetId`, `tradeDate`, `sourceId`);

-- AddForeignKey
ALTER TABLE `Quote`
    ADD CONSTRAINT `Quote_sourceId_fkey`
    FOREIGN KEY (`sourceId`) REFERENCES `MarketDataSource`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `RealtimeQuote`
    ADD CONSTRAINT `RealtimeQuote_assetId_fkey`
    FOREIGN KEY (`assetId`) REFERENCES `Asset`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `RealtimeQuote`
    ADD CONSTRAINT `RealtimeQuote_sourceId_fkey`
    FOREIGN KEY (`sourceId`) REFERENCES `MarketDataSource`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
