# Code review — InvestmentPortfolio backend

Scope: full `src/` tree (~160 files), `prisma/schema.prisma`, security-sensitive
paths (auth, sessions, CSRF, money movement, market-data HTTP), plus targeted
greps for risky patterns. Verified against 64/64 integration tests, stress-test
results (`docs/stress-test-report.md`) and `tsc`/`eslint` clean state.

**Status: all actionable findings resolved** (see "Resolution" notes inline).

## Verdict

The codebase is in good shape — well above typical course-project quality.
Architecture (ports/adapters, services, thin routers), validation (zod),
error envelope, audit trail and test coverage are consistent.

## Findings & resolutions

### Medium

1. **Full position liquidation was impossible** — RESOLVED.
   `PortfolioTradeService` required `quantity < holding` and the repository
   used `quantity: { gt }`, so a position could never reach zero. Both checks
   now allow `quantity == holding` (`scaledCompare(...) < 0` /
   `{ gte }`). A fully-sold position remains as a zero-quantity row — this is
   required because the API has no "add asset to existing portfolio" endpoint
   (BUY needs an existing position row), and the average-cost formula handles
   `quantity = 0` correctly. Covered by the updated
   `portfolioTrades.integration.test.ts` (sell 10 + sell remaining 5 → qty "0").

2. **Audit/polling failures bypassed the structured logger** — RESOLVED.
   `AuditService` and `MarketDataPollingWorker` now accept an injected
   `onError`/`onRunError` callback (default no-op, preserving the
   application-layer purity — no infrastructure imports); `main.ts` wires
   both to `logger.error`.

3. **N+1 FX lookups in valuation** — RESOLVED.
   `PortfolioValuationService.getValuation` caches `resolveRate` promises per
   `(from, to, tradeDate)` for the duration of the request.

### Low / hardening

4. **Swagger UI and `openapi.json` were public in all environments** —
   RESOLVED. `createApp` accepts `apiDocsEnabled`; `main.ts` enables docs
   unless `NODE_ENV=production`, with an `API_DOCS_ENABLED=true` escape hatch
   (new optional env var, validated in `env.ts`).

5. **Rate limiting is in-memory only** — ACCEPTED LIMITATION.
   `express-rate-limit` MemoryStore is correct for the single-process
   deployment; limits reset on restart and would need a shared store
   (Redis/DB) for multi-instance. Documented, no code change.

6. **No cap on payment cards + duplicate PANs allowed** — RESOLVED.
   `registerCard` now rejects when the user already has 10 cards
   (`PaymentCardLimitError` → 422 `CARD_LIMIT_EXCEEDED`) or an ACTIVE card
   with the same PAN hash exists (`DuplicatePaymentCardError` → 409
   `CARD_ALREADY_REGISTERED`). New repository methods
   `countPaymentCards` / `findActivePaymentCardByPanHash`. Blocked cards do
   not block re-registration of the same PAN. Note: the count check is not
   inside a transaction, so a determined concurrent burst could exceed the
   limit by a few rows — acceptable for a test-mode feature.

7. **Session cookie vs absolute session cap** — NO CHANGE (was a
   misread). Cookie `maxAge` 30 min is rolling (idle timeout); the 12 h
   `authenticatedAt` cap is NOT dead code — a continuously active session is
   force-logged-out at 12 h. Both bounds are intentional.

8. **`PrismaSessionStore.get` JSON.parse failure → 500** — RESOLVED.
   Corrupt session payloads now delete the row and return `null`
   (self-healing) instead of surfacing a 500.

9. **`scaledMul` half-up rounding** — ACCEPTED. Fixed-point BigInt math with
   8 decimals is deterministic and sufficient for the domain; drift vs exact
   decimal is sub-cent across realistic trade counts.

10. **No CORS middleware** — ACCEPTED (deliberate). Same-origin cookie
    posture (`sameSite=lax`, no CORS headers). If the frontend is served
    from another origin it needs a dev proxy or explicit CORS config —
    confirm with the frontend plan.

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
