# Code review — InvestmentPortfolio backend

Scope: full `src/` tree (~160 files), `prisma/schema.prisma`, security-sensitive
paths (auth, sessions, CSRF, money movement, market-data HTTP), plus targeted
greps for risky patterns. Verified against 64/64 integration tests, stress-test
results (`docs/stress-test-report.md`) and `tsc`/`eslint` clean state.

## Verdict

The codebase is in good shape — well above typical course-project quality.
Architecture (ports/adapters, services, thin routers), validation (zod),
error envelope, audit trail and test coverage are consistent. Findings below
are mostly minor; one functional quirk and a few hardening suggestions.

## Findings

### Medium

1. **Full position liquidation is impossible by design**
   `PortfolioTradeService.execute` rejects `SELL` when `quantity >= holding`
   (`scaledCompare(holding, qty) <= 0` → `InsufficientPositionQuantityError`),
   and `PrismaPortfolioTradeRepository` mirrors it with
   `quantity: { gt: quantity }`. A user can never close a position completely —
   always dust remains. This is asserted by
   `tests/portfolioTrades.integration.test.ts` (sellAll → 422), so it is
   intentional, but it is unusual: real brokerages allow selling 100%.
   If unintended, change both checks to `>=` / `gte` and delete the position
   row (or keep it at 0) when quantity reaches zero.

2. **Audit failures bypass the structured logger**
   `AuditService.record` and `MarketDataPollingWorker` use bare
   `console.error` instead of the pino `logger` used everywhere else. Audit
   write failures are therefore invisible in structured logs / log
   aggregation. One-line change each.

3. **N+1 FX lookups in valuation**
   `PortfolioValuationService.getValuation` awaits
   `currencyRateService.resolveRate` sequentially inside the position loop —
   up to 2 DB queries per foreign-currency position per request. With many
   positions this adds latency linearly. Fix: prefetch rates per
   (currency pair, tradeDate) or cache within the request.

### Low / hardening

4. **Swagger UI and `openapi.json` are public in all environments**
   `/docs` and `/openapi.json` have no auth/env gate. Fine for dev; consider
   disabling or admin-gating in production (`NODE_ENV` check in `app.ts`).

5. **Rate limiting is in-memory only**
   `express-rate-limit` on register/login uses the default MemoryStore —
   correct for the single-process deployment, but limits reset on restart
   and won't be shared if the app ever runs multi-instance. Acceptable now;
   document or move to a shared store when scaling out.

6. **No cap on payment cards per user**
   `registerCard` has no per-user card limit; a user can create unlimited
   `PaymentCard` rows (PANs are hashed, so no secret leak, but unbounded row
   growth). Consider a small limit (e.g. 10).

7. **Duplicate PANs are allowed**
   `panHash` has no unique constraint and `registerCard` doesn't check for
   an existing card with the same hash for the user. Real cards shouldn't be
   registered twice; either reject duplicates or document as intentional
   (test-mode convenience).

8. **Session cookie vs absolute session cap mismatch**
   Cookie `maxAge` is 30 min (rolling) while `authenticatedAt` allows 12 h.
   Effective behaviour: idle timeout 30 min, hard cap unreachable because the
   cookie/session expires first. Harmless, but the 12 h check is dead code
   unless cookie maxAge is raised. Align the two values.

9. **`PrismaSessionStore.get` JSON.parse failure → 500**
   Corrupt session data throws inside `.then`, caught by `.catch(callback)`
   → express-session surfaces a 500. Rare; could delete the row and return
   `null` instead for self-healing.

10. **`scaledMul` uses half-up rounding**
    Fixed-point math (8 decimals, BigInt) is correct and safe, but
    multiplication rounds half-up — over many trades tiny rounding drift vs.
    exact decimal is possible. Acceptable for the domain; note it in
    `docs/architecture.md` if precision claims are made.

11. **No CORS middleware**
    Deliberate same-origin posture (cookie `sameSite=lax`, no `Access-Control`
    headers). If the frontend is served from another origin/port, it will
    need a dev proxy or explicit CORS config. Confirm this matches the
    frontend plan.

## Verified as solid (no action needed)

- **Money safety**: atomic `updateMany ... gte` debit guards, portfolio
  investedAmount guards, all mutations inside `$transaction`; stress test
  confirmed no negative balances under 20-way concurrent deposits/BUYs.
- **Auth**: Argon2 hashing, dummy-hash timing equalization, session
  regeneration on login, CSRF token rotation, `timingSafeEqual` comparison,
  12 h absolute cap, secure cookie flags in production.
- **SSRF hardening** for admin-configured market-data endpoints: HTTPS-only,
  no IP literals/localhost, DNS-resolution checked against public ranges via
  pinned `lookup`, secret query-param blocklist, response size/content-type
  limits, no redirect following.
- **Input validation**: zod schemas with `.strict()`, amount pattern
  `^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$` everywhere money is accepted,
  ownership checks (`findOwnedBy`) on every portfolio-scoped route.
- **Idempotency**: DB-backed begin/complete/abandon with request-hash
  mismatch detection; verified exactly-once under concurrency.
- **No raw SQL** except the `SELECT 1` readiness probe; no `eval`, no
  `Math.random` in security paths, no secrets in code/logs.
- **Error handling**: consistent `{error:{code,message}}` envelope with
  requestId; unhandled errors logged and returned as generic 500.

## Recommended order of work

1. Decide on finding #1 (full SELL) — product decision, then small fix.
2. Swap `console.error` → `logger.error` (#2) — trivial.
3. Rate-cache FX lookups in valuation (#3) — small perf win.
4. Env-gate `/docs` (#4) before any real deployment.
