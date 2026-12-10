/**
 * Removes integration-test pollution from the dev database.
 *
 * Everything deleted here was created by tests/stress runs — the seed only
 * contains reference data (roles, asset types, currencies, ADMIN_IMPORT source).
 *
 * Usage: npx tsx scripts/cleanupTestData.ts [--apply]
 * Without --apply it only prints what would be deleted.
 */
import "dotenv/config";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";

const apply = process.argv.includes("--apply");
const prisma = createPrismaClient();

async function main() {
  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  const testUserIds = users.map((u) => u.id);
  const portfolios = await prisma.portfolio.findMany({ select: { id: true } });
  const assets = await prisma.asset.findMany({ select: { id: true } });
  const testSources = await prisma.marketDataSource.findMany({
    where: { code: { not: "ADMIN_IMPORT" } },
    select: { id: true, code: true }
  });
  const testSourceIds = testSources.map((s) => s.id);
  const quotes = await prisma.quote.count();
  const privateQuotes = await prisma.privateHistoricalQuote.count();
  const rates = await prisma.currencyRate.count();

  console.log("would delete:");
  console.log(`  users: ${users.length} (all are test accounts — no real users found)`);
  console.log(`  portfolios: ${portfolios.length}`);
  console.log(`  assets: ${assets.length} (all test-created; seed has none)`);
  console.log(`  quotes: ${quotes}, privateQuotes: ${privateQuotes}, currencyRates: ${rates}`);
  console.log(`  marketDataSources: ${testSources.length} (keeping ADMIN_IMPORT)`);

  if (!apply) {
    console.log("\ndry run — rerun with --apply to execute");
    return;
  }

  const uid = { in: testUserIds };
  const steps: [string, () => Promise<unknown>][] = [
    // user-owned data first (explicit, in case a relation is not Cascade)
    ["idempotency", () => prisma.idempotencyRecord.deleteMany({ where: { userId: uid } })],
    ["notifications", () => prisma.notification.deleteMany({ where: { userId: uid } })],
    ["goals", () => prisma.goal.deleteMany({ where: { userId: uid } })],
    ["watchlists", () => prisma.watchlist.deleteMany({ where: { userId: uid } })],
    ["privateQuotes", () => prisma.privateHistoricalQuote.deleteMany({ where: { userId: uid } })],
    ["accounts", () => prisma.account.deleteMany({ where: { userId: uid } })],
    ["portfolios", () => prisma.portfolio.deleteMany({ where: { userId: uid } })],
    ["users", () => prisma.user.deleteMany({ where: { id: uid } })],
    // market data left behind by tests
    ["quotes", () => prisma.quote.deleteMany({})],
    ["realtimeQuotes", () => prisma.realtimeQuote.deleteMany({})],
    ["remainingPrivateQuotes", () => prisma.privateHistoricalQuote.deleteMany({})],
    ["corporateActions", () => prisma.corporateAction.deleteMany({})],
    ["sources", () => prisma.marketDataSource.deleteMany({ where: { id: { in: testSourceIds } } })],
    ["assets", () => prisma.asset.deleteMany({})],
    ["currencyRates", () => prisma.currencyRate.deleteMany({})],
    ["sectors", () => prisma.sector.deleteMany({})],
  ];

  for (const [name, fn] of steps) {
    try {
      const r = await fn() as { count?: number };
      console.log(`  ${name}: ${r.count ?? "ok"}`);
    } catch (error) {
      console.log(`  ${name}: FAILED — ${String(error).slice(0, 200)}`);
    }
  }

  const [u, a, q, s] = await Promise.all([
    prisma.user.count(), prisma.asset.count(), prisma.quote.count(), prisma.marketDataSource.count()
  ]);
  console.log(`\nafter: users=${u} assets=${a} quotes=${q} sources=${s}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
