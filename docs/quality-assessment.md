# Quality assessment — InvestmentPortfolio backend

Overall grade: **8/10** for a backend of this class. Not a "student CRUD" —
in several areas the code reads as a production-grade prototype rather than
a coursework exercise.

## By category

**Architecture — 9/10**
Ports & adapters, clean application/infrastructure/presentation split,
services free of HTTP concerns, constructor DI. The only liberty: application
services accept error callbacks for logging (correct, but non-standard).
`src/domain` was dead weight — removed.

**Money correctness — 9/10**
Strongest area: fixed-point BigInt arithmetic instead of floats, atomic
`updateMany ... gte` overdraft guards, all mutations inside `$transaction`,
FX snapshots on every operation, DB-backed idempotency with request-hash.
The stress test proved: 20 concurrent same-key deposits → exactly one
credit; BUY/SELL races → no negative balances. A level many "adult"
projects fail to reach.

**Security — 8.5/10**
Argon2, dummy-hash timing equalization, session regeneration on login, CSRF
with `timingSafeEqual`, auth rate limiting, helmet, strict zod validation,
exemplary SSRF filtering for market-data endpoints (DNS pinning, public-range
checks, secret query-param blocklist). PANs are hashed — only last4 stored.
Deductions: public Swagger (now env-gated), no IP-based audit restrictions,
rate limiting only on auth endpoints.

**Testing — 8/10**
64 integration tests against a live server+DB, a ~70-endpoint stress suite
with race/load phases. Weakness: tests share one DB → cross-test pollution
(observed when running files selectively), no unit tests for the pure
`scaledDecimal` math.

**Observability — 7/10**
Structured JSON logs with requestId, end-to-end correlation, audit trail of
all mutations, live/ready health checks. Missing: metrics (Prometheus),
tracing, alerting — unnecessary for coursework, required for production.

**Operations — 6.5/10**
Graceful shutdown, squashed Prisma baseline migration, seed, cleanup
scripts. Missing: PM2/Docker, CI pipeline, multi-instance readiness. Enough
for local runs and demos; a real deployment needs containerization and env
discipline.

## What sets it apart from a typical course project

- Idempotency and races are **proven by tests**, not just claimed
- FX model with rate/date/source pinned on every operation — accounting
  grade, not "just multiply"
- SSRF protection on outbound HTTP — what many production teams forget
- Documentation for the explanatory note already in `docs/`
  (architecture, changes, stress report, code review)

## Honest residual weaknesses

- **Weighted-average cost instead of FIFO** — FIFO is stricter for RU tax
  reporting; documented simplification
- **No historical portfolio snapshots** — returns are point-in-time, no
  equity curves
- **Approximate benchmark spread** — cumulative return vs annual rate, not
  like-for-like
- **Single point of failure** — one Node process, single MySQL; fine for
  scale, not for highload
- **Cross-currency goal aggregation** — MONTHLY_INCOME sums only portfolios
  in one currency

## Verdict

For the explanatory note and defense this is **strong work**: the
architecture is explainable, financial logic is correct and stress-proven,
security is above course average. What separates it from "production" is
infrastructure (containerization, metrics, Redis for rate-limit/sessions at
scale) — a next stage, not a defect of the current code.

On the scale "coursework / good backend / production" — a **solid middle
between the second and third, closer to the second with elements of the
third**.
