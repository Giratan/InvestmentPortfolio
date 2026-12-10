import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";

test("Prisma connects to MySQL and can execute a query", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const prisma = createPrismaClient();

  try {
    await prisma.$connect();
    const result = await prisma.$queryRaw<Array<{ value: bigint }>>`SELECT 1 AS value`;
    assert.equal(result[0]?.value, 1n);
  } finally {
    await prisma.$disconnect();
  }
});

test("seeded reference data is present", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const prisma = createPrismaClient();

  try {
    await prisma.$connect();
    const [roles, assetTypes, reportFormats] = await Promise.all([
      prisma.role.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      prisma.assetType.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      prisma.reportFormat.findMany({ select: { name: true }, orderBy: { name: "asc" } })
    ]);

    assert.deepEqual(
      roles.map(({ name }) => name).sort(),
      ["ADMIN", "INVESTOR"]
    );
    assert.deepEqual(
      assetTypes.map(({ name }) => name).sort(),
      ["BOND", "ETF", "FUND", "OTHER", "STOCK"]
    );
    assert.deepEqual(
      reportFormats.map(({ name }) => name).sort(),
      ["DOCX", "HTML", "PDF"]
    );
  } finally {
    await prisma.$disconnect();
  }
});
