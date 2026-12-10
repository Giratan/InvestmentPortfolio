-- AlterTable
ALTER TABLE `MarketDataSource`
    ADD COLUMN `authType` ENUM('NONE', 'BEARER_TOKEN_ENV', 'API_KEY_HEADER_ENV') NOT NULL DEFAULT 'NONE',
    ADD COLUMN `credentialEnvKey` VARCHAR(191) NULL,
    ADD COLUMN `credentialHeaderName` VARCHAR(64) NULL,
    ADD COLUMN `endpointTemplate` VARCHAR(2048) NULL,
    ADD COLUMN `mappingProfile` JSON NULL,
    ADD COLUMN `pollIntervalSeconds` INTEGER NOT NULL DEFAULT 60,
    MODIFY `isEnabled` BOOLEAN NOT NULL DEFAULT false;
