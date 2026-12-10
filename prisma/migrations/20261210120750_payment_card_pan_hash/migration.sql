/*
  Warnings:

  - Added the required column `panHash` to the `PaymentCard` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `paymentcard` ADD COLUMN `panHash` VARCHAR(64) NOT NULL;
