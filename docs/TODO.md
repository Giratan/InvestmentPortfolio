# Project TODO

Updated: 2026-12-09

The server is the current focus. The frontend remains deferred until the
backend API and core workflows are stable.

**Deadline:** 2026-12-18. Prioritize assignment-required deliverables and defer
optional scope; see the credit-efficient workflow in [HANDOFF.md](./HANDOFF.md).

For detailed handoff context, implementation conventions, calculation
assumptions and next-step guidance, see [HANDOFF.md](./HANDOFF.md).

## Completed

- [x] Modular TypeScript/Express server, Prisma/MySQL, REST and OpenAPI base.
- [x] Server-side authentication, sessions, CSRF protection and role checks.
- [x] Asset catalog and historical quote import/read APIs.
- [x] Administrator-managed market-data sources, approved mappings and
  scheduled quote polling.
- [x] Optional local Ollama mapping suggestions and Windows setup script.
- [x] User-owned portfolio and position API, ownership checks, atomic
  replacement, exact decimal validation, soft deletion, OpenAPI and integration
  coverage.
- [x] **Portfolio analysis MVP** — implemented a source-backed, fixed-weight
  rebalanced scenario (not realized investor history), explicit quote-source
  provenance, synchronized quote-date validation, 252-return minimum, and
  server-side return, volatility, Sharpe, historical VaR and HHI metrics.
  Sharpe supports compatible manual and explicit currency-benchmark modes.
- [x] **Persisted analysis snapshots** — completed runs are stored with their
  metrics, method, portfolio weights, source provenance and inputs; owners can
  list their analyses through a bounded cursor-paginated API.
- [x] **Deterministic analysis interpretation** — each new saved run receives a
  factual Russian-language summary and methodological caveats by default.
- [x] **AI interpretation provider** — `AI_PROVIDER=ollama` sends calculated
  metrics to the local Ollama chat API (`AI_OLLAMA_MODEL`/`OLLAMA_MODEL`),
  validates `{summary, risks, recommendations}` and stores the result with
  `source: "external"` plus a mandatory non-advisory disclaimer; any provider
  failure falls back to the deterministic interpretation. Loopback-only URLs,
  bounded responses, 90 s timeout.
- [x] **User activity history feed** — `GET /api/activity-events` exposes the
  authenticated user's own audit trail (actor or User-entity events) with the
  same filters/pagination as the admin audit endpoint.
- [x] **AI user-activity insights** — `GET /api/activity-events/insights`
  aggregates portfolios, completed analyses (metric averages) and the user's
  event history, then returns a narrative via `AIProvider.explainActivity`
  (Ollama product-analytics prompt when enabled, deterministic factual
  fallback otherwise, mandatory non-advisory disclaimer).
- [x] **HTML analysis report** — authenticated users can generate and download
  an archived HTML report based on a saved analysis snapshot.
- [x] **DOCX analysis report** — generate, archive and re-download a Word
  document based on the same saved snapshot and deterministic interpretation.
- [x] **PDF analysis report** — generate, archive and re-download a PDF using
  the shared report content and a bundled Cyrillic-capable font.
- [x] **Benchmark-rate import and storage** — administrator-only RUONIA/RUB,
  SOFR/USD and €STR/EUR synchronization, official-source parsing and a
  dedicated provenance-tracked observation store.
- [x] **Benchmark-aware Sharpe** — source-specific calendar-day accrual,
  seven-day freshness checks, no silent fallback, and fixing provenance in
  saved analysis snapshots and all report formats.

## Remaining

- [x] **Confirm RUONIA day-count basis** — the Bank of Russia index methodology
  specifies a per-day leap-year fraction (`1/366` or `1/365`) over `(T,t]`.
  The analysis accrual and saved benchmark assumption now use that convention.
- [x] **Private quote-file fallback**: user-scoped CSV UTF-8 preview and
  all-or-nothing import, strict row validation and analysis fallback are
  implemented without modifying shared quotes. Shared quotes take priority
  by date; private rows fill gaps. XLSX is out of the first-stage scope.
- [x] **Audit trail**: `AuditService` records significant authentication and
  user-data changes (auth lifecycle, portfolio writes, analysis runs, report
  generation, quote imports, catalog and market-data administration,
  benchmark-rate sync) with user, IP and user-agent context. Records never
  include passwords, tokens, secrets or raw uploaded documents. Administrators
  can review events through `GET /api/audit-events` with filters and cursor
  pagination; the endpoint is documented in OpenAPI.
- [x] **API and quality completion**: every route is documented in OpenAPI
   (verified 34/34 under `/api/v1`), coverage is ~94% lines, and
   `npm run openapi:export` writes `openapi.json` for Postman import.
- [x] **Commercial-grade hardening (core)**: versioned API (`/api/v1` +
   deprecated `/api` alias), `X-Request-Id` correlation, structured JSON
   logging with `LOG_LEVEL`, liveness/readiness probes, Zod-validated
   startup env, unified `{error:{code,message,details?},requestId}`
   contract, `Idempotency-Key` support on analysis and both quote imports
   (`IdempotencyRecord` table), transactionality audit, cursor-only
   pagination. Remaining backlog (rate-limit store, worker split,
   OpenTelemetry, API keys, GDPR deletion, data export) is tracked in
   [architecture.md](./architecture.md).
- [ ] **Architecture deliverables**: prepare C4, UML, data-model/3NF rationale,
   architecture decisions and quality results for the project report.
- [ ] **Separate client project**: plan and implement the UI only after the
   server workflows and API contracts have stabilized.

## Constraints

- Keep business rules, authorization and calculations on the server.
- Keep user portfolios and uploaded quote data isolated by owner.
- Preserve financial precision with decimal strings and database Decimal
  columns; do not use binary floating-point for persisted money/quantity.
- The local Ollama model suggests market-data mappings only; an administrator
  must approve them. It does not calculate financial results.
- Keep local database credentials and other secrets in the ignored `.env`.
