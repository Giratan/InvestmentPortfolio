/**
 * Stress & correctness test for the InvestmentPortfolio API.
 *
 * Usage: npx tsx scripts/stressTest.ts [baseUrl]
 * Env:   BASE_URL (default http://127.0.0.1:3001)
 *
 * The script expects the real server (src/main.ts) to be running against the
 * configured DATABASE_URL. It creates its own fixtures (users prefixed
 * `stress-`, asset `STRS*`, source `STRS_*`) and removes them at the end.
 *
 * TRUST_PROXY_HOPS=1 must be set on the server for per-user X-Forwarded-For
 * rate-limit buckets to work; without it all load users share one bucket.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- stress script inspects ad-hoc JSON responses */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";
import { UserRoleName, AssetTypeName } from "@prisma/client";

const BASE_URL = process.argv[2] ?? process.env.BASE_URL ?? "http://127.0.0.1:3001";
const RUN = randomBytes(4).toString("hex");
const PASSWORD = "Stress-test-password-123!";

// ---------------------------------------------------------------- metrics --

interface Agg {
  n: number;
  statuses: Map<number, number>;
  lat: number[];
  bytes: number;
  failures: string[];
}
const metrics = new Map<string, Agg>();
const checks: { name: string; ok: boolean; detail: string }[] = [];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

function record(tag: string, status: number, ms: number, bytes: number, note?: string) {
  let agg = metrics.get(tag);
  if (!agg) {
    agg = { n: 0, statuses: new Map(), lat: [], bytes: 0, failures: [] };
    metrics.set(tag, agg);
  }
  agg.n += 1;
  agg.statuses.set(status, (agg.statuses.get(status) ?? 0) + 1);
  agg.lat.push(ms);
  agg.bytes += bytes;
  if (note) agg.failures.push(`${status} ${note}`);
}

function check(name: string, ok: boolean, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

// ----------------------------------------------------------------- client --

class Client {
  cookie = "";
  csrf = "";
  constructor(public ip: string) {}

  private baseHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      "x-forwarded-for": this.ip,
      ...extra
    };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf) h["x-csrf-token"] = this.csrf;
    return h;
  }

  async call(
    tag: string,
    method: string,
    path: string,
    opts: { json?: unknown; text?: string; contentType?: string; idem?: string; auth?: boolean; raw?: boolean } = {}
  ): Promise<{ status: number; ms: number; json?: any; text?: string; reportId?: string }> {
    const headers = this.baseHeaders();
    let body: string | undefined;
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.text !== undefined) {
      headers["content-type"] = opts.contentType ?? "text/csv";
      body = opts.text;
    }
    if (opts.idem) headers["idempotency-key"] = opts.idem;

    const started = performance.now();
    let status = 0;
    let text = "";
    let json: any;
    let reportId: string | undefined;
    try {
      const res = await fetch(`${BASE_URL}${path}`, {
        method,
        headers,
        body,
        redirect: "manual"
      });
      status = res.status;
      reportId = res.headers.get("x-report-id") ?? undefined;
      const setCookies = (res.headers as any).getSetCookie?.() ?? [];
      if (setCookies.length > 0) this.cookie = setCookies[0]!.split(";")[0]!;
      text = await res.text();
      try { json = JSON.parse(text); } catch { /* csv/text */ }
    } catch (error) {
      record(tag, 0, performance.now() - started, 0, String(error));
      return { status: 0, ms: performance.now() - started };
    }
    const ms = performance.now() - started;
    record(tag, status, ms, text.length);
    if (opts.raw) return { status, ms, text, reportId };
    return { status, ms, json, text, reportId };
  }

  async guest(): Promise<void> {
    const r = await this.call("auth.csrf-token", "GET", "/api/auth/csrf-token", { auth: false });
    this.csrf = r.json?.csrfToken ?? "";
  }

  async register(email: string, displayName: string): Promise<number> {
    const r = await this.call("auth.register", "POST", "/api/auth/register", {
      json: { email, password: PASSWORD, displayName },
      auth: false
    });
    if (r.json?.csrfToken) this.csrf = r.json.csrfToken;
    return r.status;
  }

  async login(email: string): Promise<number> {
    const r = await this.call("auth.login", "POST", "/api/auth/login", {
      json: { email, password: PASSWORD },
      auth: false
    });
    if (r.json?.csrfToken) this.csrf = r.json.csrfToken;
    return r.status;
  }
}

async function loginClient(ip: string, email: string): Promise<Client> {
  const c = new Client(ip);
  await c.guest();
  const status = await c.login(email);
  if (status !== 200) throw new Error(`login failed for ${email}: ${status}`);
  return c;
}

async function pool<T>(items: T[], concurrency: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let idx = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i]!, i);
    }
  }));
}

// ------------------------------------------------------------------ setup --

const prisma = createPrismaClient();
const tag = (s: string) => `setup.${s}`;

async function main() {
  console.log(`Stress test against ${BASE_URL} (run ${RUN})`);

  // health first — fail fast if server is down
  for (const p of ["/api/health/live", "/api/health/ready", "/api/health", "/openapi.json"]) {
    const r = await fetch(`${BASE_URL}${p}`);
    record(`public.${p}`, r.status, 0, 0);
    if (p.includes("live") && r.status !== 200) throw new Error(`server not reachable: ${p} -> ${r.status}`);
  }
  console.log("server reachable\n");

  // ---- fixtures -----------------------------------------------------------
  const usd = await prisma.currency.findUniqueOrThrow({ where: { code: "USD" } });
  const stockType = await prisma.assetType.findUniqueOrThrow({ where: { name: AssetTypeName.STOCK } });
  const investorRole = await prisma.role.findUniqueOrThrow({ where: { name: UserRoleName.INVESTOR } });
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: UserRoleName.ADMIN } });

  const source = await prisma.marketDataSource.create({
    data: { code: `STRS_${RUN}`.slice(0, 64), name: "Stress test source", type: "ADMIN_IMPORT", isEnabled: true }
  });

  const asset = await prisma.asset.create({
    data: {
      ticker: `STRS${RUN}`.slice(0, 32),
      name: `Stress asset ${RUN}`,
      assetTypeId: stockType.id,
      currencyId: usd.id
    }
  });

  // 320 daily quotes so portfolio analysis has enough observations
  const quotes = [];
  const basePrice = 100;
  for (let i = 320; i >= 1; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const price = (basePrice + Math.sin(i / 7) * 15 + (i % 13)).toFixed(4);
    quotes.push({
      assetId: asset.id,
      sourceId: source.id,
      tradeDate: d,
      openPrice: price, closePrice: price, highPrice: String(Number(price) * 1.01),
      lowPrice: String(Number(price) * 0.99), volume: "1000"
    });
  }
  await prisma.quote.createMany({ data: quotes });
  record(tag("fixtures.quotes"), 201, 0, 0);

  const passwordHash = await new Argon2PasswordHasher().hash(PASSWORD);

  const mkUser = (email: string, name: string, roleId: string) =>
    prisma.user.create({
      data: { email, displayName: name, passwordHash, roleId },
      select: { id: true, email: true }
    });

  const adminEmail = `stress-admin-${RUN}@example.test`;
  const probeEmail = `stress-probe-${RUN}@example.test`;
  const admin = await mkUser(adminEmail, "Stress Admin", adminRole.id);
  const probe = await mkUser(probeEmail, "Stress Probe", investorRole.id);

  // 24 load users, each with own portfolio (single stress-asset position)
  const LOAD_USERS = 24;
  const loadUsers: { id: string; email: string; portfolioId: string }[] = [];
  for (let i = 0; i < LOAD_USERS; i++) {
    const u = await mkUser(`stress-load-${RUN}-${i}@example.test`, `Load ${i}`, investorRole.id);
    const pf = await prisma.portfolio.create({
      data: {
        userId: u.id,
        name: `Load portfolio ${i}`,
        baseCurrencyId: usd.id,
        investedAmount: "10000",
        positions: { create: [{ assetId: asset.id, quantity: "100", weight: "100", purchasePrice: "95" }] }
      },
      select: { id: true }
    });
    loadUsers.push({ id: u.id, email: u.email, portfolioId: pf.id });
  }
  record(tag("fixtures.users"), 201, 0, 0);

  // currency rate USD->RUB for FX-path coverage (admin upsert tested later too)
  const rub = await prisma.currency.findUnique({ where: { code: "RUB" } });
  if (rub) {
    await prisma.currencyRate.create({
      data: {
        baseCurrencyId: usd.id, quoteCurrencyId: rub.id,
        rate: "90", rateDate: new Date(), source: "MANUAL"
      }
    }).catch(() => undefined);
  }

  // ================================================================ PHASE 1
  console.log("== PHASE 1: functional sweep (every endpoint) ==");

  // --- public endpoints ---
  {
    const c = new Client(`10.99.${RUN}.1`);
    await c.call("public.catalog.asset-types", "GET", "/api/catalog/asset-types");
    await c.call("public.catalog.currencies", "GET", "/api/catalog/currencies");
    await c.call("public.catalog.sectors", "GET", "/api/catalog/sectors");
    await c.call("public.catalog.assets", "GET", "/api/catalog/assets?limit=20");
    await c.call("public.openapi", "GET", "/openapi.json");
    // unauthenticated probes must be 401
    const unauth = await c.call("auth.me.unauth", "GET", "/api/auth/me");
    check("GET /api/auth/me without session -> 401", unauth.status === 401, `got ${unauth.status}`);
    const unauthPort = await c.call("portfolios.list.unauth", "GET", "/api/portfolios");
    check("GET /api/portfolios without session -> 401", unauthPort.status === 401, `got ${unauthPort.status}`);
  }

  // register via API (counts toward rate limit — do it once, early)
  const registerEmail = `stress-reg-${RUN}@example.test`;
  {
    const c = new Client(`10.99.${RUN}.2`);
    await c.guest();
    const st = await c.register(registerEmail, "Stress Registrant");
    check("POST /api/auth/register -> 201", st === 201, `got ${st}`);
    // register does not create a session — login is required afterwards
    const li = await c.login(registerEmail);
    check("POST /api/auth/login after register -> 200", li === 200, `got ${li}`);
    const me = await c.call("auth.me", "GET", "/api/auth/me");
    check("GET /api/auth/me after login -> 200", me.status === 200, `got ${me.status}`);
    await c.call("auth.logout", "POST", "/api/auth/logout");
    const meAfter = await c.call("auth.me.after-logout", "GET", "/api/auth/me");
    check("session invalidated after logout -> 401", meAfter.status === 401, `got ${meAfter.status}`);
  }

  // --- sessions ---
  const adminIp = `10.98.${RUN}.1`;
  const probeIp = `10.98.${RUN}.2`;
  const adminClient = await loginClient(adminIp, adminEmail);
  const probeClient = await loginClient(probeIp, probeEmail);
  check("admin + probe login", true);

  // --- admin: user admin ---
  {
    const list = await adminClient.call("admin.users.list", "GET", "/api/users?limit=10");
    check("GET /api/users (admin) -> 200", list.status === 200, `got ${list.status}`);
    const created = await adminClient.call("admin.users.create", "POST", "/api/users", {
      json: { email: `stress-created-${RUN}@example.test`, password: PASSWORD, displayName: "Created", role: "INVESTOR" }
    });
    check("POST /api/users -> 201", created.status === 201, `got ${created.status}`);
    const newUserId = created.json?.user?.id ?? created.json?.item?.id;
    if (newUserId) {
      const patched = await adminClient.call("admin.users.patch", "PATCH", `/api/users/${newUserId}`, {
        json: { displayName: "Created Renamed" }
      });
      check("PATCH /api/users/:id -> 200", patched.status === 200, `got ${patched.status}`);
    }
    // non-admin must be forbidden
    const forbidden = await probeClient.call("admin.users.forbidden", "GET", "/api/users");
    check("GET /api/users as investor -> 403", forbidden.status === 403, `got ${forbidden.status}`);
  }

  // --- admin: catalog writes ---
  let catalogAssetId: string | undefined;
  {
    const cur = await adminClient.call("admin.catalog.currency.create", "POST", "/api/catalog/currencies", {
      json: { code: "XTS", name: "Stress Test Currency" }
    });
    check("POST /api/catalog/currencies -> 201", cur.status === 201, `got ${cur.status}`);
    const dup = await adminClient.call("admin.catalog.currency.dup", "POST", "/api/catalog/currencies", {
      json: { code: "XTS", name: "Dup" }
    });
    check("duplicate currency -> 409", dup.status === 409, `got ${dup.status}`);

    const sec = await adminClient.call("admin.catalog.sector.create", "POST", "/api/catalog/sectors", {
      json: { name: `Stress Sector ${RUN}` }
    });
    check("POST /api/catalog/sectors -> 201", sec.status === 201, `got ${sec.status}`);
    const sectorId = sec.json?.sector?.id ?? sec.json?.item?.id;

    const ast = await adminClient.call("admin.catalog.asset.create", "POST", "/api/catalog/assets", {
      json: {
        ticker: `CTX${RUN}`.slice(0, 32), name: "Catalog stress asset",
        assetType: "STOCK", currencyId: usd.id, sectorId
      }
    });
    check("POST /api/catalog/assets -> 201", ast.status === 201, `got ${ast.status}`);
    catalogAssetId = ast.json?.asset?.id ?? ast.json?.item?.id;
    if (catalogAssetId) {
      const patch = await adminClient.call("admin.catalog.asset.patch", "PATCH", `/api/catalog/assets/${catalogAssetId}/active`, {
        json: { isActive: false }
      });
      check("PATCH /api/catalog/assets/:id/active -> 200", patch.status === 200, `got ${patch.status}`);
      await adminClient.call("admin.catalog.asset.reactivate", "PATCH", `/api/catalog/assets/${catalogAssetId}/active`, {
        json: { isActive: true }
      });
    }
  }

  // --- admin: currency rates ---
  {
    const upsert = await adminClient.call("admin.currency-rates.upsert", "POST", "/api/currency-rates", {
      json: { baseCurrencyCode: "USD", quoteCurrencyCode: "RUB", rate: "91.5", rateDate: new Date().toISOString().slice(0, 10) }
    });
    check("POST /api/currency-rates -> 200/201", upsert.status === 200 || upsert.status === 201, `got ${upsert.status}`);
    const list = await adminClient.call("admin.currency-rates.list", "GET", "/api/currency-rates?limit=10");
    check("GET /api/currency-rates -> 200", list.status === 200, `got ${list.status}`);
    const asUser = await probeClient.call("admin.currency-rates.forbidden", "POST", "/api/currency-rates", {
      json: { baseCurrencyCode: "USD", quoteCurrencyCode: "RUB", rate: "1" }
    });
    check("POST /api/currency-rates as investor -> 403", asUser.status === 403, `got ${asUser.status}`);
    // CBR sync — external; accept 200 or 502 (documented)
    const sync = await adminClient.call("admin.currency-rates.sync", "POST", "/api/currency-rates/sync");
    console.log(`  INFO  POST /api/currency-rates/sync -> ${sync.status} (external CBR fetch)`);
    check("CBR sync endpoint responds", sync.status === 200 || sync.status === 502, `got ${sync.status}`);
  }

  // --- admin: benchmark rates ---
  {
    const list = await adminClient.call("admin.benchmark-rates.get", "GET", "/api/market-data/benchmark-rates/RUB?from=2025-01-01&through=2026-12-31");
    check("GET /api/market-data/benchmark-rates/RUB -> 200/400", list.status === 200 || list.status === 400, `got ${list.status}`);
    const sync = await adminClient.call("admin.benchmark-rates.sync", "POST", "/api/market-data/benchmark-rates/RUB/sync", {
      json: { from: "2025-01-01", through: "2025-01-31" }
    });
    console.log(`  INFO  POST /api/market-data/benchmark-rates/RUB/sync -> ${sync.status} (external fetch)`);
    check("benchmark sync endpoint responds", [200, 201, 400, 422, 502].includes(sync.status), `got ${sync.status}`);
  }

  // --- admin: market data providers ---
  {
    const sources = await adminClient.call("admin.mdp.sources.list", "GET", "/api/market-data/sources");
    check("GET /api/market-data/sources -> 200", sources.status === 200, `got ${sources.status}`);
    const created = await adminClient.call("admin.mdp.sources.create", "POST", "/api/market-data/sources", {
      json: {
        code: `STRESS_${RUN}`.slice(0, 64), name: "Stress provider",
        endpointTemplate: "https://example.com/quotes/{ticker}", authType: "NONE",
        priority: 5000, pollIntervalSeconds: 3600
      }
    });
    check("POST /api/market-data/sources -> 201", created.status === 201, `got ${created.status}`);
    const providerId = created.json?.provider?.id ?? created.json?.item?.id ?? created.json?.source?.id;
    if (providerId) {
      const patched = await adminClient.call("admin.mdp.sources.patch", "PATCH", `/api/market-data/sources/${providerId}`, {
        json: { isEnabled: false }
      });
      check("PATCH /api/market-data/sources/:id -> 200", patched.status === 200, `got ${patched.status}`);
      const sugg = await adminClient.call("admin.mdp.mapping-suggest", "POST", `/api/market-data/sources/${providerId}/mapping-suggestions`, {
        json: { sample: { lastPrice: 123.45 } }
      });
      check("POST mapping-suggestions -> 200/422", sugg.status === 200 || sugg.status === 422, `got ${sugg.status}`);
      const imp = await adminClient.call("admin.mdp.historical-import", "POST", `/api/market-data/sources/${providerId}/historical-quotes/import`, {
        json: { assetId: asset.id, from: "2026-01-01", through: "2026-01-10" }
      });
      console.log(`  INFO  historical-quotes/import -> ${imp.status} (external fetch)`);
      check("historical import endpoint responds", [200, 201, 400, 404, 422, 502, 503].includes(imp.status), `got ${imp.status}`);
    }
  }

  // --- admin: shared quote import + fetch ---
  {
    const quoteRows = [
      { tradeDate: "2026-12-20", openPrice: "101", closePrice: "102", highPrice: "103", lowPrice: "100", volume: "500" },
      { tradeDate: "2026-12-21", openPrice: "102", closePrice: "103", highPrice: "104", lowPrice: "101", volume: "600" }
    ];
    const imp = await adminClient.call("admin.quotes.import", "POST", `/api/market-data/assets/${asset.id}/quotes/import`, {
      json: { quotes: quoteRows }
    });
    check("POST /api/market-data/assets/:id/quotes/import -> 200/201", imp.status === 200 || imp.status === 201, `got ${imp.status} ${imp.text?.slice(0, 120)}`);
    const fetchQuotes = await adminClient.call("user.quotes.fetch", "POST", `/api/market-data/assets/${asset.id}/quotes/fetch`, {
      json: { from: "2026-12-20", through: "2026-12-21" }
    });
    console.log(`  INFO  quotes/fetch -> ${fetchQuotes.status} (external provider fetch)`);
    check("quotes/fetch endpoint responds", [200, 201, 400, 404, 422, 502, 503].includes(fetchQuotes.status), `got ${fetchQuotes.status}`);
  }

  // --- admin: corporate actions ---
  {
    const exDate = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const payDate = new Date(Date.now() + 17 * 86_400_000).toISOString().slice(0, 10);
    const created = await adminClient.call("admin.corp-actions.create", "POST", "/api/corporate-actions", {
      json: { assetId: asset.id, type: "DIVIDEND", amountPerShare: "2.5", exDate, payDate }
    });
    check("POST /api/corporate-actions -> 201", created.status === 201, `got ${created.status}`);
    const list = await adminClient.call("admin.corp-actions.list", "GET", "/api/corporate-actions?limit=10");
    check("GET /api/corporate-actions -> 200", list.status === 200, `got ${list.status}`);
    const asUser = await probeClient.call("admin.corp-actions.forbidden", "POST", "/api/corporate-actions", {
      json: { assetId: asset.id, type: "DIVIDEND", amountPerShare: "1", exDate }
    });
    check("POST /api/corporate-actions as investor -> 403", asUser.status === 403, `got ${asUser.status}`);
  }

  // --- audit (admin) ---
  {
    const audit = await adminClient.call("admin.audit.list", "GET", "/api/audit-events?limit=10");
    console.log(`  INFO  GET /api/audit-events -> ${audit.status}`);
    check("audit-events endpoint responds", [200, 403].includes(audit.status), `got ${audit.status}`);
  }

  // ================================================================ PHASE 2
  console.log("\n== PHASE 2: user journey (accounts -> portfolio -> trades -> analytics) ==");

  const pc = probeClient;
  let portfolioId: string | undefined;
  let cardId: string | undefined;
  let watchlistId: string | undefined;
  let goalId: string | undefined;

  // accounts
  {
    const create = await pc.call("user.accounts.create", "POST", "/api/accounts", { json: { currencyCode: "USD" } });
    check("POST /api/accounts -> 201", create.status === 201, `got ${create.status}`);
    const dup = await pc.call("user.accounts.dup", "POST", "/api/accounts", { json: { currencyCode: "USD" } });
    check("duplicate account -> 4xx", dup.status >= 400 && dup.status < 500, `got ${dup.status}`);
    await pc.call("user.accounts.get", "GET", "/api/accounts");
    await pc.call("user.accounts.statement", "GET", "/api/accounts/statement");
    await pc.call("user.accounts.statement.csv", "GET", "/api/accounts/statement/export");
    await pc.call("user.accounts.transactions", "GET", "/api/accounts/transactions?limit=10");
    await pc.call("user.accounts.ledger", "GET", "/api/accounts/ledger?limit=10");
  }

  // cards + money movement
  {
    const card = await pc.call("user.cards.create", "POST", "/api/accounts/cards", {
      json: { pan: "4242 4242 4242 4242", holderName: "Stress Probe" }
    });
    check("POST /api/accounts/cards -> 201", card.status === 201, `got ${card.status}`);
    cardId = card.json?.card?.id;
    await pc.call("user.cards.list", "GET", "/api/accounts/cards");
    const badPan = await pc.call("user.cards.bad-pan", "POST", "/api/accounts/cards", { json: { pan: "1234" } });
    check("invalid PAN rejected -> 4xx", badPan.status >= 400 && badPan.status < 500, `got ${badPan.status}`);

    const deposit = await pc.call("user.deposits.create", "POST", "/api/accounts/deposits", {
      json: { cardId, amount: "20000" }, idem: `dep-${RUN}-1`
    });
    check("POST /api/accounts/deposits -> 201", deposit.status === 201, `got ${deposit.status}`);

    // idempotent replay — same key+body must not double-charge
    const replay = await pc.call("user.deposits.replay", "POST", "/api/accounts/deposits", {
      json: { cardId, amount: "20000" }, idem: `dep-${RUN}-1`
    });
    check("idempotent replay -> 200/201 (no double charge)", replay.status === 200 || replay.status === 201, `got ${replay.status}`);

    const stmt = await pc.call("user.accounts.statement.after-deposit", "GET", "/api/accounts/statement");
    const balance = stmt.json?.account?.cashBalance ?? stmt.json?.balance;
    check("balance reflects single deposit (20000)", String(balance) === "20000" || String(balance) === "20000.00000000", `balance=${balance}`);

    const withdraw = await pc.call("user.withdrawals.create", "POST", "/api/accounts/withdrawals", {
      json: { amount: "1000" }, idem: `wd-${RUN}-1`
    });
    check("POST /api/accounts/withdrawals -> 201", withdraw.status === 201, `got ${withdraw.status}`);

    const overWithdraw = await pc.call("user.withdrawals.overdraw", "POST", "/api/accounts/withdrawals", {
      json: { amount: "999999" }, idem: `wd-${RUN}-over`
    });
    check("overdraft withdrawal rejected -> 4xx", overWithdraw.status >= 400 && overWithdraw.status < 500, `got ${overWithdraw.status}`);
  }

  // portfolio CRUD
  {
    const create = await pc.call("user.portfolios.create", "POST", "/api/portfolios", {
      json: {
        name: `Stress portfolio ${RUN}`,
        baseCurrencyId: usd.id,
        positions: [
          { assetId: asset.id, quantity: "50", weight: "100", purchasePrice: "90" }
        ]
      }
    });
    check("POST /api/portfolios -> 201", create.status === 201, `got ${create.status}`);
    portfolioId = create.json?.item?.id;
    await pc.call("user.portfolios.list", "GET", "/api/portfolios");
    await pc.call("user.portfolios.get", "GET", `/api/portfolios/${portfolioId}`);
    const put = await pc.call("user.portfolios.update", "PUT", `/api/portfolios/${portfolioId}`, {
      json: {
        name: `Stress portfolio ${RUN} v2`,
        baseCurrencyId: usd.id,
        positions: [
          { assetId: asset.id, quantity: "60", weight: "100", purchasePrice: "90" }
        ]
      }
    });
    check("PUT /api/portfolios/:id -> 200", put.status === 200, `got ${put.status}`);
  }

  // trades — fund the portfolio first (investedAmount starts at 0)
  {
    const seed = await pc.call("user.transfers.seed", "POST", "/api/accounts/portfolio-transfers", {
      json: { portfolioId, direction: "TO_PORTFOLIO", amount: "5000" }, idem: `xfer-${RUN}-seed`
    });
    check("seed transfer TO_PORTFOLIO -> 201", seed.status === 201, `got ${seed.status}`);
    const buy = await pc.call("user.trades.buy", "POST", `/api/portfolios/${portfolioId}/trades`, {
      json: { assetId: asset.id, side: "BUY", quantity: "10", price: "100", fee: "5" },
      idem: `trade-${RUN}-buy`
    });
    check("POST trades BUY -> 201", buy.status === 201, `got ${buy.status} ${buy.text?.slice(0, 150)}`);
    const buyReplay = await pc.call("user.trades.buy-replay", "POST", `/api/portfolios/${portfolioId}/trades`, {
      json: { assetId: asset.id, side: "BUY", quantity: "10", price: "100", fee: "5" },
      idem: `trade-${RUN}-buy`
    });
    check("trade idempotent replay", buyReplay.status === 200 || buyReplay.status === 201 || buyReplay.status === 409, `got ${buyReplay.status}`);

    const overdraw = await pc.call("user.trades.overdraw", "POST", `/api/portfolios/${portfolioId}/trades`, {
      json: { assetId: asset.id, side: "BUY", quantity: "999999", price: "100" }
    });
    check("overdraft BUY rejected -> 4xx", overdraw.status >= 400 && overdraw.status < 500, `got ${overdraw.status}`);

    const sellAll = await pc.call("user.trades.sell-all", "POST", `/api/portfolios/${portfolioId}/trades`, {
      json: { assetId: asset.id, side: "SELL", quantity: "71", price: "110" }
    });
    check("oversell beyond holding rejected -> 4xx", sellAll.status >= 400 && sellAll.status < 500, `got ${sellAll.status}`);

    const sell = await pc.call("user.trades.sell", "POST", `/api/portfolios/${portfolioId}/trades`, {
      json: { assetId: asset.id, side: "SELL", quantity: "10", price: "110" }
    });
    check("POST trades SELL -> 201", sell.status === 201, `got ${sell.status}`);

    await pc.call("user.trades.list", "GET", `/api/portfolios/${portfolioId}/trades?limit=20`);
    await pc.call("user.trades.export", "GET", `/api/portfolios/${portfolioId}/trades/export`);
  }

  // valuation / rebalancing / benchmark / analysis / reports
  {
    const val = await pc.call("user.valuation", "GET", `/api/portfolios/${portfolioId}/valuation`);
    check("GET valuation -> 200", val.status === 200, `got ${val.status}`);
    check("valuation has totals", val.json?.totals?.totalPortfolioValue !== undefined, JSON.stringify(val.json?.totals ?? {}).slice(0, 120));

    await pc.call("user.rebalancing", "GET", `/api/portfolios/${portfolioId}/rebalancing`);
    await pc.call("user.benchmark", "GET", `/api/portfolios/${portfolioId}/benchmark`);

    const analysis = await pc.call("user.analysis.run", "POST", `/api/portfolios/${portfolioId}/analysis`, {
      json: { from: "2025-12-01", through: "2026-12-20", riskFreeRateMode: "manual", annualRiskFreeRate: "0.05" }
    });
    check("POST analysis -> 200/201", analysis.status === 200 || analysis.status === 201, `got ${analysis.status} ${analysis.text?.slice(0, 200)}`);
    const analysisId = analysis.json?.item?.analysisId;
    await pc.call("user.analyses.list", "GET", `/api/portfolios/${portfolioId}/analyses`);
    check("analysis id exposed for reports", typeof analysisId === "string" && analysisId.length > 0, `analysisId=${analysisId}`);
    if (analysisId) {
      for (const format of ["html", "docx", "pdf"] as const) {
        const rep = await pc.call(`user.reports.${format}`, "POST", `/api/portfolios/${portfolioId}/analyses/${analysisId}/reports/${format}`);
        check(`POST report ${format} -> 200/201`, rep.status === 200 || rep.status === 201, `got ${rep.status}`);
        if (rep.reportId) {
          const dlPath = format === "html"
            ? `/api/portfolios/${portfolioId}/analyses/${analysisId}/reports/${rep.reportId}`
            : `/api/portfolios/${portfolioId}/analyses/${analysisId}/reports/${rep.reportId}/${format}`;
          const dl = await pc.call(`user.reports.${format}.download`, "GET", dlPath);
          console.log(`  INFO  report ${format} download -> ${dl.status} (${dl.text?.length ?? 0}b)`);
        }
      }
    }
  }

  // activity + insights
  {
    await pc.call("user.activity.events", "GET", "/api/activity-events?limit=10");
    await pc.call("user.activity.insights", "GET", "/api/activity-events/insights");
  }

  // watchlist
  {
    const wl = await pc.call("user.watchlists.create", "POST", "/api/watchlists", { json: { name: `Stress WL ${RUN}` } });
    check("POST /api/watchlists -> 201", wl.status === 201, `got ${wl.status}`);
    watchlistId = wl.json?.watchlist?.id;
    await pc.call("user.watchlists.list", "GET", "/api/watchlists");
    const item = await pc.call("user.watchlists.item.add", "POST", `/api/watchlists/${watchlistId}/items`, {
      json: { assetId: asset.id, note: "stress" }
    });
    check("POST watchlist item -> 201", item.status === 201, `got ${item.status}`);
    const itemId = item.json?.item?.id ?? item.json?.watchlistItem?.id;
    await pc.call("user.watchlists.get", "GET", `/api/watchlists/${watchlistId}`);
    if (itemId) {
      const del = await pc.call("user.watchlists.item.delete", "DELETE", `/api/watchlists/${watchlistId}/items/${itemId}`);
      check("DELETE watchlist item -> 200/204", del.status === 200 || del.status === 204, `got ${del.status}`);
    }
    const wlPut = await pc.call("user.watchlists.update", "PUT", `/api/watchlists/${watchlistId}`, { json: { name: `Stress WL ${RUN} v2` } });
    check("PUT /api/watchlists/:id -> 200", wlPut.status === 200, `got ${wlPut.status}`);
  }

  // goals
  {
    const goal = await pc.call("user.goals.create", "POST", "/api/goals", {
      json: { name: `Stress goal ${RUN}`, type: "PORTFOLIO_VALUE", targetAmount: "100000", portfolioId }
    });
    check("POST /api/goals -> 201", goal.status === 201, `got ${goal.status}`);
    goalId = goal.json?.goal?.id;
    await pc.call("user.goals.list", "GET", "/api/goals");
    if (goalId) {
      await pc.call("user.goals.get", "GET", `/api/goals/${goalId}`);
      const put = await pc.call("user.goals.update", "PUT", `/api/goals/${goalId}`, {
        json: { name: `Stress goal ${RUN} v2`, type: "PORTFOLIO_VALUE", targetAmount: "200000", portfolioId }
      });
      check("PUT /api/goals/:id -> 200", put.status === 200, `got ${put.status}`);
    }
  }

  // notifications
  {
    await pc.call("user.notifications.generate", "POST", "/api/notifications/generate");
    const list = await pc.call("user.notifications.list", "GET", "/api/notifications?limit=20");
    check("GET /api/notifications -> 200", list.status === 200, `got ${list.status}`);
    const notifId = list.json?.items?.[0]?.id;
    if (notifId) {
      await pc.call("user.notifications.read", "POST", `/api/notifications/${notifId}/read`);
    }
    await pc.call("user.notifications.read-all", "POST", "/api/notifications/read-all");
  }

  // dividends for portfolio + tax report
  {
    await pc.call("user.dividends", "GET", `/api/corporate-actions/portfolios/${portfolioId}/dividends`);
    const tax = await pc.call("user.tax-report", "GET", `/api/portfolios/${portfolioId}/tax-report`);
    check("GET tax-report -> 200", tax.status === 200, `got ${tax.status}`);
    check("tax-report has totals", tax.json?.totals !== undefined, "");
    const taxCsv = await pc.call("user.tax-report.csv", "GET", `/api/portfolios/${portfolioId}/tax-report/export`);
    check("GET tax-report/export -> 200 text/csv", taxCsv.status === 200, `got ${taxCsv.status}`);
  }

  // portfolio transfers (account -> portfolio)
  {
    const to = await pc.call("user.transfers.to-portfolio", "POST", "/api/accounts/portfolio-transfers", {
      json: { portfolioId, direction: "TO_PORTFOLIO", amount: "2000" }, idem: `xfer-${RUN}-in`
    });
    check("transfer TO_PORTFOLIO -> 201", to.status === 201, `got ${to.status} ${to.text?.slice(0, 150)}`);
    const from = await pc.call("user.transfers.from-portfolio", "POST", "/api/accounts/portfolio-transfers", {
      json: { portfolioId, direction: "FROM_PORTFOLIO", amount: "500" }, idem: `xfer-${RUN}-out`
    });
    check("transfer FROM_PORTFOLIO -> 201", from.status === 201, `got ${from.status} ${from.text?.slice(0, 150)}`);
    const over = await pc.call("user.transfers.over", "POST", "/api/accounts/portfolio-transfers", {
      json: { portfolioId, direction: "FROM_PORTFOLIO", amount: "99999999" }, idem: `xfer-${RUN}-over`
    });
    check("over-transfer rejected -> 4xx", over.status >= 400 && over.status < 500, `got ${over.status}`);
  }

  // market data reads + private quotes
  {
    await pc.call("user.quotes.list", "GET", `/api/market-data/assets/${asset.id}/quotes?from=2026-12-01&through=2026-12-21`);
    await pc.call("user.quotes.coverage", "GET", `/api/market-data/assets/${asset.id}/quotes/coverage?from=2026-12-01&through=2026-12-21`);
    const csv = "tradeDate,openPrice,closePrice,highPrice,lowPrice,volume\n2026-12-22,100,101,102,99,700\n";
    const prev = await pc.call("user.private-quotes.preview", "POST", `/api/assets/${asset.id}/private-quotes/preview`, {
      text: csv, contentType: "text/csv"
    });
    check("private-quotes preview -> 200", prev.status === 200, `got ${prev.status} ${prev.text?.slice(0, 150)}`);
    const imp = await pc.call("user.private-quotes.import", "POST", `/api/assets/${asset.id}/private-quotes/import`, {
      text: csv, contentType: "text/csv"
    });
    check("private-quotes import -> 200/201", imp.status === 200 || imp.status === 201, `got ${imp.status} ${imp.text?.slice(0, 150)}`);
  }

  // ================================================================ PHASE 3
  console.log("\n== PHASE 3: race conditions & idempotency ==");

  // R1: same idempotency key, 20 concurrent deposits of 100
  {
    const balBefore = (await pc.call("race.balance.before", "GET", "/api/accounts/statement")).json;
    const before = Number(balBefore?.account?.cashBalance ?? balBefore?.balance ?? 0);
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      pc.call(`race.deposit.samekey`, "POST", "/api/accounts/deposits", {
        json: { cardId, amount: "100" }, idem: `race-dep-${RUN}`
      })
    ));
    const okCount = results.filter((r) => r.status === 200 || r.status === 201).length;
    const balAfter = (await pc.call("race.balance.after", "GET", "/api/accounts/statement")).json;
    const after = Number(balAfter?.account?.cashBalance ?? balAfter?.balance ?? 0);
    check("same idempotency-key deposits: exactly-once effect", Math.abs((after - before) - 100) < 0.001, `delta=${(after - before).toFixed(4)} okResponses=${okCount}`);
  }

  // R2: concurrent oversell — position qty=60, try 8x SELL 30 concurrently
  // (full liquidation allowed: 60 -> 30 -> 0, so at most two can succeed)
  {
    const results = await Promise.all(Array.from({ length: 8 }, () =>
      pc.call("race.oversell", "POST", `/api/portfolios/${portfolioId}/trades`, {
        json: { assetId: asset.id, side: "SELL", quantity: "30", price: "105" }
      })
    ));
    const succeeded = results.filter((r) => r.status === 201).length;
    check("concurrent oversell: bounded successes (<=2)", succeeded <= 2, `succeeded=${succeeded}`);
    const val = await pc.call("race.valuation.after-oversell", "GET", `/api/portfolios/${portfolioId}/valuation`);
    check("portfolio still consistent after race", val.status === 200, `got ${val.status}`);
  }

  // R3: concurrent BUYs draining investedAmount — need fresh investedAmount
  {
    // top up via transfer first
    await pc.call("race.topup", "POST", "/api/accounts/portfolio-transfers", {
      json: { portfolioId, direction: "TO_PORTFOLIO", amount: "3000" }, idem: `xfer-${RUN}-race`
    });
    // each BUY costs ~1000; investedAmount after topup is bounded — fire 10
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      pc.call("race.buy.drain", "POST", `/api/portfolios/${portfolioId}/trades`, {
        json: { assetId: asset.id, side: "BUY", quantity: "10", price: "100", fee: "0" }
      })
    ));
    const succeeded = results.filter((r) => r.status === 201).length;
    const failed = results.filter((r) => r.status === 422).length;
    check("concurrent BUYs: successes+rejections consistent", succeeded + failed === 10, `ok=${succeeded} rejected=${failed}`);
    const val = await pc.call("race.valuation.after-buys", "GET", `/api/portfolios/${portfolioId}/valuation`);
    const invested = Number(val.json?.investedAmount ?? -1);
    check("investedAmount never negative after buy race", invested >= 0, `invested=${invested}`);
  }

  // R4: rate limiting — hammer login from one IP (wrong password)
  {
    const c = new Client(`10.77.${RUN}.9`);
    await c.guest();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await c.call("race.logins.flood", "POST", "/api/auth/login", {
        json: { email: probeEmail, password: "wrong-password-xxx" }, auth: false
      });
      codes.push(r.status);
    }
    const limited = codes.filter((s) => s === 429).length;
    check("login rate limit kicks in (429s present)", limited > 0, `statuses=${codes.join(",")}`);
  }

  // ================================================================ PHASE 4
  console.log("\n== PHASE 4: load — virtual users ==");

  // login all load users (unique XFF per user); keep index alignment with loadUsers
  const loadSessions: (Client | undefined)[] = new Array<Client | undefined>(LOAD_USERS).fill(undefined);
  await pool(loadUsers, 8, async (u, i) => {
    loadSessions[i] = await loginClient(`10.60.${RUN}.${i}`, u.email);
  });
  const activeSessions = loadSessions.filter((c): c is Client => c !== undefined);
  check("24 load users logged in", activeSessions.length === LOAD_USERS, `${activeSessions.length}`);
  const pairs = loadUsers.map((u, i) => ({ c: loadSessions[i]!, u }));

  // read storm: 24 users x mixed GETs, 3 rounds
  const readPaths = (u: { portfolioId: string }) => [
    "/api/catalog/assets?limit=50",
    "/api/portfolios",
    `/api/portfolios/${u.portfolioId}/valuation`,
    `/api/portfolios/${u.portfolioId}/rebalancing`,
    "/api/notifications?limit=20",
    "/api/watchlists",
    "/api/goals",
    "/api/accounts"
  ];
  console.log("read storm: 24 users x 8 endpoints x 3 rounds = 576 requests");
  const t0 = performance.now();
  await pool(pairs, 24, async ({ c, u }) => {
    for (let round = 0; round < 3; round++) {
      await pool(readPaths(u), 8, (p) => c.call("load.read", "GET", p).then(() => undefined));
    }
  });
  const readMs = performance.now() - t0;

  // write storm: concurrent trades BUY/SELL on own portfolios (bounded amounts)
  console.log("trade storm: 24 users x 4 trades = 96 requests");
  const t1 = performance.now();
  await pool(pairs, 12, async ({ c, u }) => {
    for (let k = 0; k < 4; k++) {
      const side = k % 2 === 0 ? "BUY" : "SELL";
      const qty = side === "BUY" ? "1" : "1";
      await c.call("load.trade", "POST", `/api/portfolios/${u.portfolioId}/trades`, {
        json: { assetId: asset.id, side, quantity: qty, price: side === "BUY" ? "95" : "105" }
      });
    }
  });
  const tradeMs = performance.now() - t1;

  // notification generate storm (lazy generator — CPU/DB bound)
  console.log("notification generate: 24 concurrent");
  const t2 = performance.now();
  await pool(pairs, 24, ({ c }) => c.call("load.notifications.generate", "POST", "/api/notifications/generate").then(() => undefined));
  const notifMs = performance.now() - t2;

  // mixed journey: full cycle per user
  console.log("mixed journey: 12 users x full cycle");
  const t3 = performance.now();
  await pool(pairs.slice(0, 12), 12, async ({ c, u }, i) => {
    await c.call("journey.portfolios", "GET", "/api/portfolios");
    await c.call("journey.valuation", "GET", `/api/portfolios/${u.portfolioId}/valuation`);
    await c.call("journey.rebalancing", "GET", `/api/portfolios/${u.portfolioId}/rebalancing`);
    await c.call("journey.trades", "GET", `/api/portfolios/${u.portfolioId}/trades`);
    await c.call("journey.tax", "GET", `/api/portfolios/${u.portfolioId}/tax-report`);
    await c.call("journey.goals.create", "POST", "/api/goals", {
      json: { name: `Journey goal ${RUN}-${i}`, type: "PORTFOLIO_VALUE", targetAmount: "50000", portfolioId: u.portfolioId }
    });
    await c.call("journey.watchlist.create", "POST", "/api/watchlists", { json: { name: `Journey WL ${RUN}-${i}` } });
    await c.call("journey.notifications", "GET", "/api/notifications?limit=10");
  });
  const journeyMs = performance.now() - t3;

  // ================================================================ REPORT
  console.log("\n== RESULTS ==");
  const failedChecks = checks.filter((c) => !c.ok);
  console.log(`checks: ${checks.length - failedChecks.length}/${checks.length} passed`);

  const rows = [...metrics.entries()].map(([k, a]) => {
    const lat = [...a.lat].sort((x, y) => x - y);
    const statusStr = [...a.statuses.entries()].map(([s, n]) => `${s}:${n}`).join(" ");
    return {
      endpoint: k,
      requests: a.n,
      statuses: statusStr,
      p50: Math.round(percentile(lat, 50) * 100) / 100,
      p95: Math.round(percentile(lat, 95) * 100) / 100,
      p99: Math.round(percentile(lat, 99) * 100) / 100,
      max: Math.round(lat[lat.length - 1] ?? 0),
      errors: a.failures.slice(0, 3)
    };
  }).sort((x, y) => y.requests - x.requests);

  console.log("\n| endpoint | n | statuses | p50 ms | p95 ms | p99 ms | max ms |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    console.log(`| ${r.endpoint} | ${r.requests} | ${r.statuses} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.max} |`);
  }

  console.log(`\nphase timings: readStorm=${Math.round(readMs)}ms tradeStorm=${Math.round(tradeMs)}ms notifGen=${Math.round(notifMs)}ms journey=${Math.round(journeyMs)}ms`);

  if (failedChecks.length > 0) {
    console.log("\nFAILED CHECKS:");
    for (const c of failedChecks) console.log(`  - ${c.name} ${c.detail}`);
  }

  // ---- cleanup ----
  console.log("\n== CLEANUP ==");
  const steps: [string, () => Promise<unknown>][] = [
    ["portfolios", () => prisma.portfolio.deleteMany({ where: { userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } })],
    ["accounts", () => prisma.account.deleteMany({ where: { userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } })],
    ["notifications", () => prisma.notification.deleteMany({ where: { userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } })],
    ["goals", () => prisma.goal.deleteMany({ where: { OR: [{ userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } }, { portfolio: { userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } }] } })],
    ["watchlists", () => prisma.watchlist.deleteMany({ where: { userId: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } })],
    ["users", () => prisma.user.deleteMany({ where: { id: { in: [admin.id, probe.id, ...loadUsers.map((u) => u.id)] } } })],
    ["corpActions", () => prisma.corporateAction.deleteMany({ where: { assetId: asset.id } })],
    ["quotes", () => prisma.quote.deleteMany({ where: { assetId: asset.id } })],
    ["stressAsset", () => prisma.asset.delete({ where: { id: asset.id } })],
    ["source", () => prisma.marketDataSource.delete({ where: { id: source.id } })],
    ["catalogAsset", () => catalogAssetId ? prisma.asset.delete({ where: { id: catalogAssetId } }) : Promise.resolve()],
    ["xtsCurrency", () => prisma.currency.deleteMany({ where: { code: "XTS" } })],
    ["stressSectors", () => prisma.sector.deleteMany({ where: { name: { startsWith: "Stress Sector" } } })],
    ["stressProviders", () => prisma.marketDataSource.deleteMany({ where: { code: { startsWith: "STRESS_" } } })]
  ];
  for (const [name, fn] of steps) {
    try { await fn(); } catch (error) { console.log(`  cleanup ${name}: ${String(error).slice(0, 140)}`); }
  }
  console.log("cleanup done");

  await prisma.$disconnect();

  // machine-readable dump for the report generator
  const dump = {
    run: RUN,
    baseUrl: BASE_URL,
    checksTotal: checks.length,
    checksFailed: failedChecks.length,
    failedChecks,
    phaseMs: { readStorm: readMs, tradeStorm: tradeMs, notifGen: notifMs, journey: journeyMs },
    metrics: rows
  };
  await import("node:fs/promises").then((fs) =>
    fs.writeFile(`docs/stress-results-${RUN}.json`, JSON.stringify(dump, null, 2))
  );
  console.log(`\nresults written to docs/stress-results-${RUN}.json`);
  process.exit(failedChecks.length > 0 ? 1 : 0);
}

main().catch(async (error) => {
  console.error("stress test aborted:", error);
  await prisma.$disconnect();
  process.exit(2);
});
