CREATE TABLE `BenchmarkRateObservation` (
    `id` VARCHAR(191) NOT NULL,
    `currencyId` VARCHAR(191) NOT NULL,
    `sourceCode` ENUM('RUONIA', 'SOFR', 'ESTR') NOT NULL,
    `effectiveDate` DATE NOT NULL,
    `annualRatePercent` DECIMAL(9, 6) NOT NULL,
    `sourceUrl` VARCHAR(2048) NOT NULL,
    `fetchedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `BenchmarkRateObservation_currencyId_effectiveDate_idx`(`currencyId`, `effectiveDate`),
    UNIQUE INDEX `BenchmarkRateObservation_sourceCode_effectiveDate_key`(`sourceCode`, `effectiveDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `BenchmarkRateObservation`
    ADD CONSTRAINT `BenchmarkRateObservation_currencyId_fkey`
    FOREIGN KEY (`currencyId`) REFERENCES `Currency`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
