CREATE TABLE `PrivateHistoricalQuote` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `assetId` VARCHAR(191) NOT NULL,
    `tradeDate` DATE NOT NULL,
    `openPrice` DECIMAL(24, 8) NOT NULL,
    `closePrice` DECIMAL(24, 8) NOT NULL,
    `highPrice` DECIMAL(24, 8) NOT NULL,
    `lowPrice` DECIMAL(24, 8) NOT NULL,
    `volume` DECIMAL(36, 8) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PrivateHistoricalQuote_assetId_tradeDate_idx`(`assetId`, `tradeDate`),
    UNIQUE INDEX `PrivateHistoricalQuote_userId_assetId_tradeDate_key`(`userId`, `assetId`, `tradeDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `PrivateHistoricalQuote`
    ADD CONSTRAINT `PrivateHistoricalQuote_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `PrivateHistoricalQuote_assetId_fkey`
    FOREIGN KEY (`assetId`) REFERENCES `Asset`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;
