-- CreateTable
CREATE TABLE `PortfolioTrade` (
    `id` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `assetId` VARCHAR(191) NOT NULL,
    `side` ENUM('BUY', 'SELL') NOT NULL,
    `quantity` DECIMAL(24, 8) NOT NULL,
    `price` DECIMAL(24, 8) NOT NULL,
    `fee` DECIMAL(24, 8) NOT NULL DEFAULT 0,
    `currencyId` VARCHAR(191) NOT NULL,
    `settledAmount` DECIMAL(24, 8) NOT NULL,
    `fxRate` DECIMAL(24, 8) NULL,
    `fxRateDate` DATE NULL,
    `fxSource` VARCHAR(64) NULL,
    `fxDirection` VARCHAR(8) NULL,
    `executedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PortfolioTrade_portfolioId_executedAt_idx`(`portfolioId`, `executedAt`),
    INDEX `PortfolioTrade_assetId_idx`(`assetId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PortfolioTrade` ADD CONSTRAINT `PortfolioTrade_portfolioId_fkey` FOREIGN KEY (`portfolioId`) REFERENCES `Portfolio`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PortfolioTrade` ADD CONSTRAINT `PortfolioTrade_assetId_fkey` FOREIGN KEY (`assetId`) REFERENCES `Asset`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PortfolioTrade` ADD CONSTRAINT `PortfolioTrade_currencyId_fkey` FOREIGN KEY (`currencyId`) REFERENCES `Currency`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
