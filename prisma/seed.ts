import "dotenv/config";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";

const prisma = createPrismaClient();

async function seed(): Promise<void> {
  await prisma.$transaction([
    prisma.role.createMany({
      data: [
        { name: "INVESTOR", description: "Manages personal investment portfolios." },
        { name: "ADMIN", description: "Manages shared reference data." }
      ],
      skipDuplicates: true
    }),
    prisma.assetType.createMany({
      data: [
        { name: "STOCK" },
        { name: "BOND" },
        { name: "ETF" },
        { name: "FUND" },
        { name: "OTHER" }
      ],
      skipDuplicates: true
    }),
    prisma.currency.createMany({
      data: [
        { code: "RUB", name: "Russian ruble" },
        { code: "USD", name: "US dollar" },
        { code: "EUR", name: "Euro" }
      ],
      skipDuplicates: true
    }),
    prisma.reportFormat.createMany({
      data: [
        { name: "PDF" },
        { name: "DOCX" },
        { name: "HTML" }
      ],
      skipDuplicates: true
    }),
    prisma.marketDataSource.createMany({
      data: [{
        code: "ADMIN_IMPORT",
        name: "Administrator import",
        type: "ADMIN_IMPORT",
        isEnabled: true
      }],
      skipDuplicates: true
    })
  ]);
}

try {
  await seed();
} catch (error: unknown) {
  console.error("Database seed failed.", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
