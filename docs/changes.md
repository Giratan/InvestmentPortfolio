# Change log

## 2026-12-10 - DB cleanup tooling + market data provider catalog

- `scripts/cleanupTestData.ts` — removes integration-test pollution
  (test users/assets/quotes/sources) with `--apply` dry-run-first flow;
  reference data (roles, asset types, currencies, ADMIN_IMPORT source) kept.
- `docs/market-data-providers.md` — catalog of free market-data APIs
  (MOEX ISS, Yahoo, Stooq, Alpha Vantage, Finnhub, Twelve Data, Tiingo,
  marketstack, Polygon, Tinkoff, crypto APIs, FX sources) with the provider
  contract (`endpointTemplate` + `mappingProfile`) and a MOEX ISS example.
  No provider is enabled by default — admin configures via
  `POST /api/market-data/sources`.

## 2026-12-10 - Backend stress test + CBR sync fix

- `scripts/stressTest.ts` — full-coverage stress/correctness harness: sweeps
  every API endpoint, runs a complete user journey, verifies money-race
  invariants (idempotent deposits exactly-once, oversell/overdraft
  rejection, non-negative investedAmount) and drives 24 concurrent virtual
  users through read/trade/notification/journey load. Results JSON lands in
  `docs/stress-results-*.json`; report in `docs/stress-test-report.md`
  (79/79 checks green).
- Fix: `POST /api/currency-rates/sync` returned 500 when the CBR payload
  contained currencies missing from the catalog — `upsertRate` threw an
  unmapped generic error mid-loop. `CurrencyRateRepository` gained
  `knownCurrencyCodes()`; sync now filters fixings to catalog currencies
  before upserting and reports the actually-stored `syncedCount`.

## 2026-12-10 - Tax report and realized P&L on trades

- `PortfolioTrade.realizedProfitLoss` (migration `trade_realized_pnl`):
  SELL trades now store realized P&L in portfolio currency at execution —
  proceeds (`settledAmount`, fee-inclusive) minus cost basis
  (`quantity × purchasePrice` converted at the trade's FX snapshot).
  Uses weighted-average cost, consistent with the stored `purchasePrice`;
  buy-side fees are not part of the security cost basis (they stay in
  `investedAmount` cash accounting).
- `GET /api/portfolios/{id}/tax-report?from&through` — JSON report:
  trades in period (with realized P&L and FX snapshot), expected dividend
  income per corporate action (converted at the ex-date fixing),
  PORTFOLIO_INVEST/PAYOUT cash flows, totals (counts, settled amounts,
  fees, realized P&L, dividend income) and a `truncated` flag (5000-row cap).
- `GET /api/portfolios/{id}/tax-report/export` — CSV of the same trades
  (quoted cells, FX columns, realizedProfitLoss column).

## 2026-12-10 - Engagement features: corporate actions, rebalancing, watchlist, goals, notifications, benchmark

- `CorporateAction` (DIVIDEND/SPLIT) + admin CRUD
  `GET/POST/DELETE /api/corporate-actions` and per-portfolio summary
  `GET /api/corporate-actions/portfolios/{id}/dividends` (upcoming dividends,
  expected amounts converted to portfolio currency at the ex-date fixing,
  yield on cost, expected annual income). Future ex-dates allowed
  (announced dividends).
- `GET /api/portfolios/{id}/rebalancing`: current vs target weight drift
  from valuation, suggested BUY/SELL quantities and amounts in portfolio
  currency (HOLD below drift threshold).
- `Watchlist`/`WatchlistItem` + CRUD `/api/watchlists` incl. items;
  items enriched with latest close (private quotes preferred).
- `Goal` (PORTFOLIO_VALUE / MONTHLY_INCOME) + CRUD `/api/goals` with
  progress computed from valuation / expected dividend income.
- `Notification` + `GET /api/notifications`, `POST /generate` (lazy
  dividend-upcoming generator, dedupeKey unique), `POST /read-all`,
  `POST /{id}/read`.
- `GET /api/portfolios/{id}/benchmark`: unrealized return vs latest
  official benchmark rate (RUONIA/SOFR/ESTR) and spread.
- `GET /api/portfolios/{id}/trades/export`: CSV export of trades
  (max 5000 rows).
- Migration: `corporate_actions`, `watchlists`, `watchlist_items`,
  `goals`, `notifications`.

## 2026-12-10 - Portfolio trades, valuation and statement export

- Added `PortfolioTrade` journal and `POST/GET /api/portfolios/{id}/trades`:
  BUY/SELL settle against `Portfolio.investedAmount` (portfolio-currency
  cash) inside one Prisma transaction — BUY debits invested amount and
  grows position quantity with weighted-average `purchasePrice`, SELL
  credits proceeds and shrinks quantity (full liquidation rejected; remove
  the position via portfolio PUT instead). Cross-currency trades convert
  at the latest `CurrencyRate` fixing on the execution date and freeze the
  FX snapshot on the trade.
- Added `GET /api/portfolios/{id}/valuation`: per-position latest close
  (private user quotes preferred over shared when newer/equal), market
  value and cost basis converted to portfolio currency at the fixing on
  the quote date, unrealized P&L, `unpricedPositions` count and portfolio
  totals (`investedAmount` cash + securities market value).
- `PortfolioView` now exposes `investedAmount`; new repo methods
  `listLatestForAssets`/`listLatestForUserAssets` return the latest close
  per asset with deterministic source preference (enabled source by
  priority, then code).
- Added `GET /api/accounts/statement/export` — CSV download of account
  transactions (max 5000 rows, quoted cells, FX columns included).
- Migration: `portfolio_trades`.

## 2026-12-10 - CBR exchange-rate sync

- Added `POST /api/currency-rates/sync` (admin-only, audited as
  `CURRENCY_RATE_SYNC`): `CurrencyRateService.syncOfficialRates` fetches
  today's fixings through the new `CurrencyRateProvider` port and upserts
  them with `source=CBR`.
- `CbrCurrencyRateProvider` reads `cbr-xml-daily.ru/daily_json.js` over the
  SSRF-hardened HTTPS transport (`safePublicLookup`, 15s timeout, 2MB cap)
  and converts CBR `Nominal`-based quotes into per-unit `XXX→RUB` rates;
  malformed payloads and provider failures surface as 502
  `CURRENCY_RATE_SOURCE_UNAVAILABLE` and store nothing.
- Manual admin fixings (`source=MANUAL`) and CBR fixings coexist in
  `CurrencyRate`; `resolveRate` picks the latest fixing per pair regardless
  of source, so a manual override simply wins by recency on its date.

## 2026-12-10 - Accounts, test-mode payments and FX rates

- Added the accounts module (test mode): one `Account` per user in a single
  chosen currency with `cashBalance`, `PaymentCard` instruments (Luhn-validated,
  masked PAN + SHA-256 hash only, never the full number), `AccountTransaction`
  journal (`DEPOSIT`/`WITHDRAWAL`/`PORTFOLIO_INVEST`/`PORTFOLIO_PAYOUT`,
  statuses, optional FX snapshot fields) and `LedgerEntry` records for every
  completed operation.
- Test cards mirror payment-processor sandbox semantics:
  `4242...4242` (Visa) and `5555...4444` (Mastercard) approve with a simulated
  card-side `testBalance`; `4000...0002` always declines; `4000...009995`
  declines with insufficient funds. Non-test PANs register but deposits are
  rejected with `LIVE_PAYMENTS_UNSUPPORTED`.
- Money movement is atomic inside `PrismaAccountRepository.applyOperation`:
  balance guards (`updateMany ... gte`) make overdrafts and over-payouts fail
  with 422 instead of racing; card test balances and
  `Portfolio.investedAmount` (new column) move in the same transaction.
- Added `CurrencyRate` fixings (`base/quote/rate/rateDate/source`) with manual
  admin upserts via `POST /api/currency-rates` and listing; manual rates carry
  `source=MANUAL`. `CurrencyRateService.resolveRate` returns the latest fixing
  on or before a date and transparently inverts inverse-only pairs, recording
  `fxDirection` on the transaction.
- Portfolio transfers convert the account-currency amount into the portfolio
  base currency at the resolved fixing and store the full FX snapshot
  (amount, currency, rate, rateDate, source, direction) on the transaction —
  the rate is frozen at operation time for auditability.
- New endpoints: `GET/POST /api/accounts`, `/statement`, `/transactions`,
  `/ledger`, `/cards` (GET/POST/DELETE), `/deposits`, `/withdrawals`,
  `/portfolio-transfers`, `GET/POST /api/currency-rates` (admin).
- Migrations: `accounts_payments_fx`, `portfolio_invested_amount`,
  `payment_card_pan_hash`.

## 2026-12-10 - User-facing quote coverage and provider fetch

- Added `GET /api/market-data/assets/{assetId}/quotes/coverage`: lightweight
  per-date coverage across shared sources (with per-source counts) and the
  caller's private uploads, plus `effectiveDateCount` and `analysisReady`
  (>= 253 dates) via `QuoteCoverageService` and new
  `listCoverageForAsset`/`listCoverageForUserAsset` repository methods.
- Added `POST /api/market-data/assets/{assetId}/quotes/fetch`
  (authenticated, idempotent, audited as `PROVIDER_QUOTES_FETCH`):
  `ProviderQuoteFetchService` resolves `period` (1Y/3Y/5Y/MAX) or explicit
  `from`/`through`, then queries every enabled provider with
  `historicalQuoteMapping` in priority order, upserting each result under
  its own source provenance and reporting per-source outcomes.
- Hardened `PrismaMarketDataProviderRepository.listProviders` to skip
  PROVIDER rows without `endpointTemplate` (legacy/test rows bypassing
  service validation previously broke listing and fetch with a 500).

## 2026-12-09 - Historical provider quotes, query-param auth, paid AI option

- Removed the dead `EventPublisher` port; documented the broker decision in
  architecture.md instead of keeping an unused seam.
- Implemented the `MarketDataProvider` port:
  `JsonApiHistoricalMarketDataProvider` fetches daily OHLCV over the shared
  SSRF-hardened HTTPS transport (`marketDataHttp.ts`, extracted from
  `HttpsRealtimeMarketDataFetcher`), resolving `{ticker}`/`{from}`/`{through}`
  template placeholders and an optional `historicalQuoteMapping` block inside
  the approved mapping profile.
- Added `POST /api/market-data/sources/{id}/historical-quotes/import`
  (admin-only, idempotent, audited as
  `MARKET_DATA_HISTORICAL_QUOTES_IMPORTED`): validates range (<= 3660 days),
  OHLC relations, duplicate dates and <= 5000 records, then upserts quotes
  keyed by the provider as `MarketDataSource` provenance via the new
  `HistoricalQuoteRepository.upsertForAssetWithSource`.
- Added `API_KEY_QUERY_ENV` provider auth type: the API key is injected into
  the request query string from an env var at fetch time; templates still
  reject secret-looking query parameters. Requires Prisma enum migration
  `20261209214026_market_data_query_auth`.
- Added `AI_PROVIDER=openai`: `OpenAiCompatibleAIProvider` targets any
  OpenAI-compatible `/chat/completions` endpoint with `AI_API_BASE_URL`
  (https), `AI_API_KEY` and `AI_API_MODEL`; shared prompts/schemas/limits
  extracted to `aiShared.ts` used by both Ollama and OpenAI adapters.
- Endpoint templates may now contain `{from}`/`{through}` placeholders.

## 2026-12-06 - Initial server foundation

- Created a separate `InvestmentPortfolio` server project.
- Approved Express, TypeScript, PostgreSQL, Prisma and modular layered architecture.
- Added strict TypeScript configuration and package scripts.
- Added a minimal health endpoint and OpenAPI/Swagger foundation.
- Added an `AIProvider` boundary and deterministic fallback implementation.
- Deferred portfolio, authentication, calculation, report and database features
  until the foundation receives review and approval.

### Quick review - server foundation corrections

- Added environment loading through `dotenv`.
- Added Prisma and PostgreSQL packages to the server dependencies.
- Added `/openapi.json` so Swagger and external API tooling share one source.
- Added a structured JSON response for unknown routes.
- Added server-side logging for unhandled HTTP errors.
- Confirmed that the health and 404 tests remain isolated and close their
  temporary HTTP servers.
- Updated Zod to the patched 4.x line.
- Reviewed npm audit findings: remaining Prisma 6 CLI dependency advisories
  require a major Prisma 7 upgrade, so no forced or potentially breaking
  dependency change was applied.

## Unreleased - Local database and future integration seams

- Added a PostgreSQL Compose service with a persistent volume and readiness
  health check, avoiding a host PostgreSQL installation for local development.
- Moved the AI provider contract into the application layer and added an
  application port for normalized historical market quotes.
- Added an event-publisher port as a future broker boundary without connecting
  it to application behavior.
- Documented why and where external market data, external AI, a message broker
  and microservice extraction can be added later.

### Quick review

- Confirmed local Compose defaults match the existing `DATABASE_URL`; local
  credentials are explicitly documented as unsuitable for production.
- Kept provider-specific payloads and infrastructure details outside the new
  application ports.
- Left deferred ports unwired so they do not imply unavailable integrations.
- Verified the test suite, TypeScript build, Compose configuration and database
  readiness. Lint remains unavailable because the project has no ESLint v9
  flat configuration file.

## Unreleased - Prisma database foundation

- Added PostgreSQL URL validation and a Prisma client factory.
- Connected the API startup/shutdown lifecycle to PostgreSQL.
- Added idempotent seed data for roles, asset types and report formats.
- Added URL validation tests and an environment-gated PostgreSQL integration
  test.
- Documented local database setup and migration/seed commands.

### Quick review

- The API does not begin listening when PostgreSQL is unavailable or
  `DATABASE_URL` is invalid.
- Seed operations are repeatable and do not invent currency/reference data
  beyond values already defined by the approved schema.
- Prisma integration tests are skipped only when no `DATABASE_URL` is set;
  configured connection failures remain visible as test failures.
- Applied the initial migration and confirmed the schema is up to date; reran
  the seed successfully to verify idempotency.
- All 6 tests and the TypeScript build pass with PostgreSQL configured. Lint
  remains blocked by the repository's missing ESLint v9 flat configuration.
- Corrected `npm run start` to target the compiled `dist/src/main.js`; verified
  the API health endpoint after connecting to PostgreSQL.

## 2026-12-06 - Switching the database to MySQL

- Replaced the active Prisma provider and connection URL validation with MySQL.
- Updated the local environment example and setup documentation for the
  installed MySQL server.
- Archived the PostgreSQL initialization migration and stopped its container;
  its Docker volume was retained.
- Removed the obsolete PostgreSQL-only Compose file.
- Generated a MySQL initial migration from the approved Prisma schema. It is
  not yet applied: Prisma detects an empty legacy migration directory as a
  pending PostgreSQL migration, and OneDrive denies removal of that directory.
- Configured local connection settings without recording credentials in the
  repository; verified MySQL connectivity and the integration query.
- Prisma schema validation, client generation, all 6 tests and the TypeScript
  build pass. Lint remains unavailable because the repository lacks ESLint v9
  flat configuration.
- Updated the integration assertion for MySQL's `BIGINT` result type.

## 2026-12-06 - Applying the MySQL migration

- Removed the stale empty PostgreSQL migration directory after it was made
  available in OneDrive; retained the archived PostgreSQL SQL.
- Applied the generated MySQL migration to `investmentportfolio` and seeded
  roles, asset types and report formats. Re-running the seed is idempotent.
- Kept connection credentials in the ignored local `.env`, not in source or
  this log.

### Quick review

- Verified MySQL connection, reference data, migration status, API startup and
  health endpoint.
- All 7 tests and the TypeScript build pass. Integration assertions normalize
  enum ordering rather than relying on database-specific ordering.
- Lint remains unavailable because the repository lacks ESLint v9 flat
  configuration.

## 2026-12-06 - Web authentication and roles

- Selected server-side MySQL sessions for browser authentication. Added
  session persistence with hashed session IDs, idle and absolute expirations,
  session rotation on login, logout revocation, and expired-session cleanup.
- Added Argon2id password hashing, normalized email registration, generic
  login failures, inactive-user checks, INVESTOR-only public registration,
  reusable role authorization middleware, and a hidden-prompt command for
  provisioning the first ADMIN account without an HTTP backdoor.
- Added synchronizer CSRF protection, HttpOnly/SameSite cookies, production
  Secure and `__Host-` cookie settings, proxy-hop configuration, and
  authentication rate limits.
- Added CSRF-token, registration, login, current-user and logout endpoints and
  documented them in OpenAPI.
- Added local session-secret configuration; the secret remains in ignored
  `.env`, not in source control.

### Quick review

- Login rotates the anonymous session; database records contain only the hash
  of the session identifier and never contain password hashes.
- Session endpoints return no-store responses; CSRF checks use constant-time
  comparison. Disabled users cannot continue using existing sessions.
- All 13 tests and the TypeScript build passed after applying the session schema
  migration. The auth integration test covers registration, duplicate emails,
  CSRF rejection, invalid credentials, login, session persistence, identity
  lookup, role rejection, deactivated-user revocation and logout.
- Production deployment must use HTTPS and a strong `SESSION_SECRET`; set
  `TRUST_PROXY_HOPS` only to the actual trusted proxy count.
- Verified the API starts against MySQL and serves its health endpoint.
- Added a hidden-password `npm run admin:create` flow for safely provisioning
  the initial ADMIN account; the example session-secret placeholder is rejected
  at startup.
- ESLint still cannot run because no ESLint v9 flat config is present. The
  production dependency audit reports four high-severity Prisma-toolchain
  advisories; automatic remediation requires a breaking Prisma major upgrade.

## 2026-12-06 - Asset catalog API

- Added application and Prisma repository boundaries for asset types,
  currencies, sectors and assets.
- Added authenticated catalog reads and administrator-only currency/sector
  creation, asset creation and asset activation changes.
- Added normalized currency codes and tickers, strict request validation,
  duplicate/reference conflict responses, text search and bounded cursor
  pagination.
- Limited inactive-asset visibility to administrators. Asset types remain
  fixed to the domain enum; currency and sector identities are not deleted or
  renamed through the API.
- Added integration coverage for authorization, normalization, duplicate
  entries, invalid references, activation, filtering and cursor validation.
- All 14 tests and the TypeScript build pass with the MySQL database; the asset
  catalog uses the existing schema, so no migration was needed.

### Quick review and final verification

- Documented the JSON response schemas for catalog create/update operations and
  confirmed the referenced schemas match the API response shape.
- All 14 tests pass, the TypeScript build succeeds, Prisma reports the database
  schema is up to date, and an API startup smoke test confirms catalog routes
  are present in OpenAPI.
- Lint remains blocked because ESLint 9 requires a flat config and the
  repository does not contain `eslint.config.*`.

## 2026-12-06 - Historical quote ingestion and retrieval

- Added an application quote service and repository port for validated
  historical quote import and date-range retrieval for downstream analysis.
- Added administrator-only, atomic OHLCV imports in batches of up to 500;
  repeated asset/trading-date entries update existing values without creating
  duplicate records.
- Added authenticated historical quote reads, ordered by trading date, and
  documented both endpoints in OpenAPI. Decimal values remain strings at the
  API boundary to preserve precision.
- Kept market data vendor-neutral. The existing `MarketDataProvider` contract
  remains available, and no external provider or credentials were introduced.
- Reused the existing MySQL `Quote` model and composite unique key; no schema
  migration was required.

### Quick review and verification

- Exact integer-scaled validation rejects invalid decimal precision, nonpositive
  prices, negative volume, malformed dates, duplicate dates per batch and
  inconsistent OHLC values before persistence.
- Imports use a database transaction and upsert on asset plus trading date.
  Integration tests cover access control, import/update, range filtering,
  invalid quote data and missing assets.
- All 15 tests pass, the TypeScript build succeeds, Prisma reports the schema
  is up to date, and an API startup smoke test confirms quote routes in OpenAPI.
- ESLint 9.39.5 is installed, but lint cannot run until the project adds the
  required `eslint.config.*` flat configuration.

## 2026-12-06 - Market-data ingestion design

- Confirmed that external market-data APIs are administered centrally, while
  user-uploaded quote files are a private fallback for that user's analysis.
- Chose periodic polling for the initial API integration path. AI will suggest
  a versioned field mapping from a provider sample; an administrator must
  approve or edit it before deterministic runtime ingestion.
- Provider response drift or invalid data must fail closed and raise an
  administrator-visible issue rather than silently accepting AI guesses.
- Distinguished daily historical OHLCV from real-time observations. The
  existing `Quote` model stores only a trading date; real-time data needs
  separate timestamped, source-aware storage.
- No provider, AI mapping flow or user-file import was implemented in this
  design step. The existing admin JSON import remains for normalized daily
  quotes.

## 2026-12-06 - Source-aware market quote storage

- Added market-data source records for administrator imports and future
  providers. Existing daily quotes are backfilled to the administrator source;
  quote uniqueness now includes the source.
- Added timestamped real-time quote storage, separate from daily OHLCV history,
  with source provenance and optional bid/ask values.
- Historical reads select one enabled source per asset/date by configured
  priority, then source code; API responses include selected source metadata.
- Added an idempotent seed entry for the administrator import source and
  updated OpenAPI and architecture documentation.
- Applied the MySQL migration with existing daily data backfilled; no provider
  polling or real-time ingestion endpoint was added in this phase.

### Quick review and verification

- The migration backfills existing daily quotes before requiring a source
  reference, retains the asset foreign key, and separates timestamped quotes
  from date-only history.
- Integration coverage verifies exact real-time decimal/timestamp persistence,
  source-specific daily rows, priority selection and fallback when a source is
  disabled.
- All 15 tests pass; the TypeScript build and idempotent seed succeed. Prisma
  reports all four migrations applied and no schema diff; API startup and
  source-aware OpenAPI schemas were smoke-tested.
- ESLint 9.39.5 is installed, but lint remains blocked by the missing
  `eslint.config.*` flat configuration.

## 2026-12-06 - Market data provider configuration

- Added administrator-only provider list/create/update APIs. New sources use a
  disabled-by-default HTTPS URL template, configurable polling interval,
  source priority and authentication mode.
- Credentials are referenced by environment variable name only; secret values
  are rejected from request bodies and are never persisted or returned.
- Added a separate `MarketDataMappingAssistant` port and deterministic
  JSON-field suggestion adapter. It proposes paths from a bounded sample,
  reports ambiguous or missing required fields, and explicitly requires
  administrator approval before a source can be enabled.
- Added versioned mapping profiles, strict endpoint/auth validation,
  administrator-only configuration, OpenAPI documentation and integration
  coverage. No provider is polled and no generative AI service is connected.
- Applied the provider configuration migration; the existing administrator
  import source remains enabled.
- Quick review closed a URL-validation gap for generic and normalized secret
  query parameter names and ensured provider names are normalized on updates.

### Quick review and verification

- Provider setup rejects non-HTTPS/local endpoints, secret-bearing query
  parameters, raw credential values, invalid auth references and enabling a
  source without an approved profile or configured environment credential.
- All 18 tests pass, the TypeScript build succeeds, and Prisma reports all five
  migrations applied with no schema diff.
- Re-ran the seed successfully and smoke-tested API startup and the provider
  configuration paths in `/openapi.json`.
- ESLint 9.39.5 is installed, but lint remains blocked until
  `eslint.config.*` is added.

## 2026-12-06 - Scheduled real-time quote polling

- Added a server-side polling worker that claims enabled providers on their
  configured schedule, requests each active asset ticker, applies the
  administrator-approved mapping and stores normalized real-time quotes.
- Added HTTPS-only outbound requests with per-request timeouts, a 1 MB JSON
  response limit, no redirect following, secret references from environment
  variables, and DNS lookup pinning that rejects private/reserved IP ranges.
- Bounded each provider cycle to 1,000 active assets and five concurrent
  requests. A cycle is all-or-nothing for quote writes; invalid responses keep
  existing quotes unchanged.
- Added polling leases and persistent next-run, last-run, last-success,
  failure-count and stable error-code fields. Administrators can inspect
  provider health through the existing source configuration response.
- Added focused polling, outbound-address and MySQL persistence tests.
- Applied the migration with `db:deploy` to preserve the existing database.
  `migrate dev` warned that an earlier rolled-back migration record has a
  different checksum; no reset was run and no database data was dropped.

### Quick review and verification

- Verified atomic quote/status updates, failure reporting without storing raw
  provider responses, strict path/value validation, and no partial writes when
  any asset response is invalid.
- All 25 tests pass, the TypeScript build succeeds, and Prisma reports all six
  migrations applied with no schema diff.

## 2026-12-06 - Local Ollama mapping assistant setup

- Added a Windows PowerShell setup script and `npm run setup:ollama`. The
  script detects Ollama and `qwen3:4b`, installs/pulls only what is missing,
  verifies the local API, and configures the app's local mapping assistant.
- Added an Ollama-backed mapping assistant using the loopback API. It treats
  samples as untrusted data, validates response shape and JSON paths, enforces
  an administrator approval requirement, and does not silently fall back.
- Kept deterministic mapping as the default. Ollama is used only for mapping
  suggestions; portfolio calculations and the separate `AI_PROVIDER` workflow
  are unchanged.
- Updated OpenAPI, `.env.example`, setup documentation and ignored temporary
  environment-file handling.

### Quick review and verification

- Corrected the Ollama prompt so field paths are relative to the selected quote
  record, matching the server's validation; added a regression test for the
  sample's root structure.
- Implemented atomic `.env` replacement with a temporary backup and cleanup.
  Confirmed the replace operation on temporary files and parsed the PowerShell
  installer successfully.
- Ran `qwen3:4b` locally against a synthetic quote sample; it returned valid
  timestamp, last, bid and ask paths, with administrator approval still
  required.
- All 29 tests pass and the TypeScript build succeeds.
- Updated the architecture description to reflect the optional local Ollama
  mapping adapter.

## 2026-12-06 - User-owned portfolio management

- Added authenticated portfolio create/list/read/replace/soft-delete endpoints.
  Portfolio ownership is derived from the session and enforced in every
  repository query; deleted and non-owned records are not exposed.
- Added atomic full-position replacement, active-asset and currency reference
  checks, duplicate-asset rejection, positive decimal quantity/price validation,
  and exact 100% weight-total validation using integer arithmetic.
- Kept quantity, price and weight as decimal strings in API responses and
  Prisma Decimal values in storage. Portfolio responses use
  `Cache-Control: no-store`.
- Documented the API in OpenAPI and added MySQL integration coverage for
  ownership, invalid weights, duplicate positions, replacement, soft deletion
  and isolation. No schema migration was needed; the portfolio tables already
  existed in the approved schema.

### Quick review and verification

- Confirmed every repository operation filters by the authenticated owner;
  failed replacement is transactional and does not discard stored positions.
- All 30 tests pass, the TypeScript build succeeds, and Prisma reports the
  MySQL schema is up to date.
- ESLint remains blocked because the repository has no ESLint 9 flat config.

## Unreleased - Source-backed portfolio analysis scenario

- Documented that the current holdings model lacks transaction history, and
  selected a fixed-weight, rebalanced scenario that is explicitly distinguished
  from realized investor performance.
- Validated the Sharpe, HHI and historical VaR definitions against William
  Sharpe's paper, the U.S. DOJ HHI reference and Investopedia's VaR
  methodology overview. Added the citations and assumptions to the
  architecture documentation.
- Required at least 252 return observations and matching quote dates across
  portfolio assets. Misaligned quote histories now fail explicitly instead of
  silently skipping dates and producing interval returns mislabeled as daily.
- Added the methodology identifier to the response and updated OpenAPI to
  describe the fixed-weight scenario, sample requirements, risk-free-rate
  input and metric limitations.
- Included the selected quote source codes and names in analysis responses so
  users can see the provenance of the price data used.
- Recorded that the annual risk-free rate remains a caller-supplied scenario
  input until a currency-specific, provenance-tracked reference-rate source is
  implemented.

### Quick review

- Confirmed analysis continues to use the preferred enabled quote source and
  does not fetch untracked data at request time.
- Added integration coverage for the full 252-return sample, quantile-based
  VaR, source priority, insufficient history, misaligned dates and currency
  mismatch.
- Final verification: all 31 tests pass, the TypeScript build succeeds, and
  Prisma reports the MySQL schema is up to date. ESLint remains blocked because
  the repository has no ESLint 9 flat configuration.

## 2026-12-07 - Agent handoff documentation

- Added `docs/HANDOFF.md` with the active architecture, completed server
  capabilities, portfolio-analysis rules and limitations, remaining work,
  coding conventions, verification commands and a recommended continuation
  sequence.
- Linked the handoff from `docs/TODO.md` so the next contributor can find it
  before starting another implementation stage.
- Recorded the 2026-12-18 project deadline and a credit-efficient workflow
  that preserves security, tests and review quality while deferring optional
  scope.

## 2026-12-07 - ESLint 9 and TypeScript configuration

- Added the flat `eslint.config.mjs` using `@eslint/js` and `typescript-eslint`,
  including recommended JavaScript and TypeScript rules.
- Updated `npm run lint` to explicitly include TypeScript files in `src`,
  `tests`, `scripts` and `prisma`. Disabled core `no-undef` for TypeScript,
  where TypeScript itself resolves identifiers, and ignored underscore-prefixed
  unused parameters for standard middleware/test-stub signatures.
- Installed the matching ESLint configuration dependencies and updated the
  package lockfile.
- Verification: `npm run lint`, `npm run build` and all 31 tests pass.
- `npm install` reported four high-severity audit findings; no forced audit
  remediation was applied as part of this lint-only change.

## 2026-12-08 - Persisted portfolio analysis snapshots

- Successful synchronous analysis runs are now saved to the existing `Analysis`
  model. Existing scalar columns retain queryable period/risk metrics, while a
  new JSON snapshot preserves the full response, methodology, position weights,
  quote sources and request assumptions.
- Added the application `PortfolioAnalysisRepository` port and Prisma adapter;
  no Prisma dependency was introduced into the application layer.
- Added owner-scoped `GET /api/portfolios/{id}/analyses` with a default page
  size of 20, a maximum of 100 and cursor pagination. Both the analysis POST
  response and history response return the saved immutable snapshot with
  `analysisId` and `createdAt`.
- Failed validation/calculation requests do not create analysis rows. Only
  completed synchronous runs are persisted; existing RUNNING/FAILED statuses
  remain unused for this synchronous workflow.
- Added additive migration `20261208014000_analysis_result_snapshot`, applied
  with `npm run db:deploy`; no reset or destructive migration was run.
- Tests cover snapshot persistence, source/position provenance, listing,
  ordering, pagination, invalid cursor, unknown portfolio and no writes after
  insufficient/misaligned history.
- The targeted analysis integration test and full suite (31/31), `npm run build`,
  `npm run lint`, and Prisma migration status all pass.
- The original assignment document referenced in earlier conversation was not
  present in the workspace or mounted session files; the handoff records this
  limitation and asks the next agent to request it before final requirement
  sign-off.

## 2026-12-09 - Deterministic analysis interpretation

- Added a factual Russian-language interpretation to each newly completed
  analysis. It summarizes the calculated period/geometric return, annualized
  volatility, Sharpe and historical VaR, then states explicit methodology
  caveats.
- No external AI or Ollama call is made; generated recommendations are empty
  to avoid presenting the output as investment advice. Older records without
  an interpretation remain readable and return `null`.
- The analysis and its `Interpretation` row are created atomically. Extended
  the analysis response/OpenAPI schema and integration tests to verify stored
  interpretation output.
- An integration test revealed the default MySQL `VARCHAR(191)` limit on
  `Interpretation.summary`; changed the Prisma field to `TEXT` and applied
  additive migration `20261209003000_interpretation_summary_text` using
  `npm run db:deploy`, without resetting or dropping existing data.
- Final verification: all 31 tests pass, TypeScript build and ESLint pass, and
  all 8 Prisma migrations are applied.

## 2026-12-09 - Archived HTML analysis reports

- Added authenticated `POST /api/portfolios/{id}/analyses/{analysisId}/reports/html`
  to generate and download an HTML report. It verifies ownership of the parent
  portfolio and only accepts a completed analysis belonging to that portfolio.
- Added owner-scoped `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}`
  to download the already archived report without regenerating it.
- Reports are rendered from the immutable saved snapshot and stored
  interpretation, then archived in the existing `Report` model as JSON
  (`schemaVersion`, `contentType`, rendered HTML). No filesystem path or new
  dependency is needed for HTML.
- The attachment includes `Content-Disposition` and `X-Report-Id`. All dynamic
  text—including administrator-controlled quote-source names—is HTML-escaped;
  the report has no scripts or external resources.
- OpenAPI and integration coverage verify initial/repeat download headers,
  persisted HTML, portfolio/analysis/report ownership and escaping of
  script-like source names.
- Final verification: all 31 tests pass, TypeScript build and ESLint pass; the
  existing 8 database migrations remain current. PDF remains in TODO.

## 2026-12-09 - Archived DOCX analysis reports

- Added the `docx` package and an infrastructure renderer that creates a
  structured Word document from the same localized report content model as
  HTML; it requires no browser or Chromium installation.
- Added authenticated `POST /api/portfolios/{id}/analyses/{analysisId}/reports/docx`
  and owner-scoped `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/docx`.
  Both require a completed analysis owned through the requested portfolio.
- DOCX bytes are stored in the existing `Report.contentJson` as base64 with a
  schema version and MIME type, and can be downloaded again byte-for-byte.
  Stored values are validated before decoding. No database migration was needed.
- OpenAPI and integration tests verify the DOCX/ZIP signature, content type,
  archived bytes and repeated download; HTML escaping coverage remains in
  place. PDF remains in TODO.
- The package install reports four high-severity npm audit findings; no forced
  remediation was run because it could introduce unrelated breaking upgrades.

## 2026-12-09 - Archived PDF analysis reports

- Added `pdfmake@0.3.16` with bundled Roboto font files to produce a paginated
  PDF without a browser/Chromium runtime. The package requires Node.js
  >=20.19.0; this minimum is declared in `package.json`.
- Added `POST /api/portfolios/{id}/analyses/{analysisId}/reports/pdf` and
  owner-scoped `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/pdf`.
  Both use the shared saved-snapshot report content model and existing
  `Report`/`ReportFormat.PDF` records.
- PDF bytes are stored in `Report.contentJson` as base64 and validated on read.
  URL access is denied and local file access is limited to the four bundled
  Roboto font files. No schema migration was needed.
- OpenAPI and integration tests verify the PDF signature, embedded font and
  Unicode map, archived bytes and repeated download.
- `npm test` (31 tests), build, lint and Prisma migration status pass. `npm
  audit` still reports four high findings in the existing Prisma dependency
  chain; no force upgrade was applied.

## 2026-12-09 - Approved currency-specific benchmark-rate policy

- Verified official rate sources and sample responses: RUONIA history and
  methodology from the Bank of Russia, SOFR JSON from the New York Fed, and
  €STR CSV from the ECB Data API.
- The user approved RUONIA for RUB, SOFR for USD and €STR for EUR. These
  benchmarks have different market definitions and must not be presented as
  interchangeable or universally risk-free.
- Agreed to keep reference-rate observations separate from asset `Quote`
  records, retain per-source provenance, calculate benchmark-mode Sharpe from
  the fixing applicable to each return interval using actual calendar days
  and source conventions, and annualize volatility/Sharpe by the existing
  252-observation convention.
- A prior fixing may cover non-publication days for at most seven calendar
  days. Missing or stale automatic data must fail clearly; manual rate remains
  available only as an explicit mode, with no silent fallback.
- This entry records a design decision only. No application code, schema,
  migration or test behavior changed in this step.

## 2026-12-09 - Official benchmark-rate import and storage

- Added fixed official-source adapters for Bank of Russia RUONIA HTML, New York
  Fed SOFR JSON and ECB €STR CSV. The adapters validate source-specific
  response shapes and dates, reject duplicate observations, and do not accept
  arbitrary URLs.
- Added the dedicated `BenchmarkRateObservation` model and application
  repository/service. Synchronization validates inclusive ranges, stores
  decimal rates with the fixed currency/source mapping, and upserts by source
  and effective date without mixing observations into asset quotes.
- Added administrator-only range-read and synchronization endpoints and
  documented their request/response contracts in OpenAPI. Requests use bounded
  HTTPS, fixed allow-listed hosts, no redirects and the existing public-IP DNS
  guard.
- Added migration `20261209020000_benchmark_rate_observations`, applied it
  safely with `prisma migrate deploy`, and seeded RUB, USD and EUR currencies.
  No database reset was used.
- The current source model records `fetchedAt`; a separate publication
  timestamp was not added because it is not consistently available across the
  three feeds.
- Live adapter verification now returns five observations each for RUB, USD
  and EUR. An earlier ECB attempt returned a temporary 503; retry succeeded
  without relaxing transport protections.
- Quick review and verification: all 36 tests pass; TypeScript build and
  ESLint pass; Prisma reports all 9 migrations applied and the schema current.
- Remaining: imported rates are not yet consumed by portfolio analysis.
  Explicit manual/benchmark modes, source-specific fixing/day-count alignment,
  seven-day freshness enforcement and snapshot/report provenance remain the
  next stage.

## 2026-12-09 - Benchmark-aware Sharpe analysis

- Preserved the existing analysis request contract: requests without
  `riskFreeRateMode` continue to use the caller's manual annual rate. Added an
  explicit `"benchmark"` mode that derives RUONIA/SOFR/€STR from the portfolio
  base currency and rejects a manual rate in that mode.
- Added source-aware interval accrual using ACT/365 for RUONIA and ACT/360 for
  SOFR and €STR. Each fixing applies from its effective date until the next
  fixing; calendar days include weekends/holidays and the previous fixing may
  carry only while it is at most seven days old. Missing/stale rates and
  unsupported currencies return clear 422 errors; there is no silent fallback.
  RUONIA's weekend/working-day accrual treatment is confirmed by the CBR
  methodology page; ACT/365 remains pending denominator confirmation against
  the official index-methodology PDF.
- Sharpe now subtracts the matching manual or benchmark return for each quote
  interval while retaining existing `sqrt(252)` annualization and volatility.
  Snapshots capture mode, selected benchmark and every applied fixing with
  effective date, annual rate, official URL and fetch time.
- Updated HTML, DOCX and PDF generation to include benchmark fixing provenance
  from the saved snapshot. No new source request occurs during report creation.
- Made `Analysis.riskFreeRate` nullable for benchmark-mode rows and applied
  additive migration `20261209030000_nullable_analysis_risk_free_rate`; manual
  rows retain their existing decimal value. Historical snapshots without new
  mode fields remain readable as manual.
- Updated request/response OpenAPI schemas, deterministic interpretation,
  architecture, TODO and handoff.
- Added focused tests for weekend/holiday ACT/360 accrual, ACT/365 RUONIA,
  multiple fixing periods, freshness boundary, stale/missing data,
  benchmark-mode Sharpe, persistence and report generation.
- Quick review and verification: all 40 tests pass; TypeScript build and
  ESLint pass; Prisma reports all 10 migrations applied and the schema current.

## 2026-12-09 - Corrected RUONIA leap-year accrual

- Verified the official Bank of Russia index methodology PDF, section 2.1,
  formula 1: the daily year fraction in `(T,t]` is `1/366` for days in a leap
  year and `1/365` otherwise. The method also distinguishes compound accrual on
  RUONIA calculation days from simple accrual on weekends and other
  non-calculation days.
- Replaced the incorrect fixed ACT/365 denominator with the source formula for
  RUONIA. SOFR and €STR remain ACT/360. New snapshots label RUONIA as
  `ACT/ACT (365/366)`.
- Kept existing saved benchmark snapshots readable with their historical
  numeric day-count values and retained those labels when creating reports.
- Added a focused year-boundary regression test, updated API/report labels and
  methodology documentation. User confirmed the next import stage should begin
  with CSV UTF-8 only; XLSX is deferred.

## 2026-12-09 - Private CSV quote fallback

- Added additive migration `20261209040000_private_historical_quotes` and
  `PrivateHistoricalQuote`, keyed by user, asset and trade date. Imported
  normalized rows are stored separately from shared quotes; the raw CSV is not
  persisted.
- Added authenticated `text/csv` preview/import endpoints. The UTF-8 CSV must
  contain exactly `tradeDate,openPrice,closePrice,highPrice,lowPrice,volume`,
  is limited to 1 MB and 500 rows, supports quoted CSV fields, and reuses the
  existing decimal/OHLC validation. Preview performs no writes; import rejects
  the complete batch on any validation error and atomically upserts valid rows
  for that user.
- Integrated private history into portfolio analysis after the portfolio
  ownership check. As selected by the user, shared enabled quote rows take
  precedence on the same asset/date, and private rows fill gaps only.
  `USER_UPLOAD` provenance is included in snapshots/reports when used; uploads
  never modify shared market-data records or another user's analysis.
- Documented both endpoints and their request/response schemas in OpenAPI;
  updated architecture, TODO and handoff, including the agreed CSV contract
  and shared-first behavior.
- Added parser tests for BOM, quoted fields, invalid headers/quoting, duplicate
  dates and OHLC rejection, plus integration coverage for preview/import,
  shared-first fallback, preservation of shared rows and cross-user isolation.
- Quick review and verification: all 45 tests pass; TypeScript build and
  ESLint pass; Prisma reports all 11 migrations applied and the schema current.

## 2026-12-09 - Audit trail

- Activated the existing `AuditEvent` model through a new
  `AuditService`/`AuditEventRepository` port and `PrismaAuditEventRepository`.
  Recording is awaited in request handlers for deterministic ordering but
  never fails the request: write errors are logged only.
- Recorded auth lifecycle events (`AUTH_REGISTER`, `AUTH_LOGIN`,
  `AUTH_LOGIN_FAILED`, `AUTH_LOGOUT`), portfolio mutations and completed
  analyses, generated HTML/DOCX/PDF reports, shared and private quote
  imports, administrator catalog changes, market-data source create/update
  (changed field names only) and benchmark-rate synchronization. Events keep
  user, IP and user-agent context; credentials, tokens, secrets and raw
  uploads are never stored.
- Added administrator-only `GET /api/audit-events` with `userId`, `action`,
  `entityType` and date-range filters plus keyset cursor pagination, and
  documented it in OpenAPI with `AuditEvent`/`AuditEventPage` schemas.
- Added `tests/audit.integration.test.ts` covering auth/user-data events,
  credential exclusion, admin-only access and catalog/portfolio recording.
- Quick review and verification: all 46 tests pass; TypeScript build and
  ESLint pass; Prisma reports all 11 migrations applied and the schema
  current. No schema change was required.

## 2026-12-09 - Administrator user management API

- Extended `AuthUserRepository` with `createUser`, `listUsers` and
  `updateUser`, implemented in `PrismaAuthUserRepository`. User lists are
  ordered by email with a cursor, `search`/`role`/`isActive` filters and
  never expose `passwordHash`.
- Added `UserAdminService` with password hashing through the existing
  `PasswordHasher` port and a self-protection rule: an administrator cannot
  deactivate or demote their own account. Deactivation takes effect on the
  next request because `getActiveUser` re-validates `isActive`.
- Added admin-only `/api/users` routes: `GET` (filtered, cursor-paginated
  list), `POST` (explicit `INVESTOR`/`ADMIN` role, 12+ character password)
  and `PATCH /{id}` (displayName, role, isActive). Successful changes are
  recorded as `USER_CREATED`/`USER_UPDATED` audit events.
- Documented the endpoints and request/response schemas in OpenAPI.
- Added `tests/userAdmin.integration.test.ts` covering role enforcement,
  creation, duplicate/weak-password rejection, login of created users,
  filters, promotion/deactivation, blocked login after deactivation,
  invalid updates and self-modification protection.
- Quick review and verification: all 47 tests pass; TypeScript build and
  ESLint pass; no schema change was required.

## 2026-12-09 - Commercial-grade API hardening

- Added request correlation: `requestContext` middleware accepts or
  generates `X-Request-Id` (validated pattern), echoes it on responses,
  includes it in error bodies and structured logs; `httpLogger` emits one
  JSON access-log line per request.
- Added `src/infrastructure/logging/logger.ts`, a dependency-free
  structured JSON logger filtered by `LOG_LEVEL`; `main.ts` now logs
  through it instead of `console.*`.
- Split health probes: `GET /api/health/live` (liveness) and
  `GET /api/health/ready` (readiness via injected `readinessCheck`, a
  `SELECT 1` against MySQL in production wiring); `/api/health` kept as a
  combined legacy probe.
- Added `loadServerEnv` (`src/infrastructure/config/env.ts`) validating
  `PORT`, `NODE_ENV`, `LOG_LEVEL`, `TRUST_PROXY_HOPS`, `AI_PROVIDER`,
  `MARKET_DATA_MAPPING_ASSISTANT`, `OLLAMA_BASE_URL` and `OLLAMA_MODEL`
  with Zod at startup; invalid configuration fails fast.
- Unified the error contract: every error response is now
  `{ error: { code, message, details? }, requestId }` with stable
  SCREAMING_SNAKE codes, produced by `sendApiError` across all routers,
  auth/CSRF middleware, rate-limit handlers, the 404 handler and the
  global error handler. The `ApiError` schema and `RequestId` /
  `IdempotencyKey` parameters are documented in OpenAPI.
- Versioned the API: all routers mount under `/api/v1` (canonical) with
  `/api` kept as a deprecated alias; OpenAPI paths now use `/api/v1` and
  `info.version` is `1.0.0`.
- Added idempotency: new `IdempotencyRecord` model (migration
  `20261209164918_idempotency_records`), `IdempotencyStore` port,
  `PrismaIdempotencyStore` and `respondIdempotent` helper. `Idempotency-Key`
  is honored on portfolio analysis and both quote-import endpoints;
  identical replays return the stored response without side effects,
  payload reuse returns 422 `IDEMPOTENCY_KEY_REUSED`, fresh duplicates
  return 409 `IDEMPOTENCY_IN_PROGRESS`, and pending records expire after
  two minutes.
- Repaired migration history drift: removed a stale failed
  `_prisma_migrations` row for `20261206203800_market_data_sources` left
  by an earlier failed apply; `migrate status` is clean and all 12
  migrations are applied.
- Verified transactionality: portfolio writes, quote imports, benchmark
  sync batches and polling commits already run in `$transaction`;
  analysis snapshots and reports are single nested `create` statements.
  Pagination is cursor/keyset-based across all unbounded collections.
- Added `npm run openapi:export` (`scripts/exportOpenapi.ts`) writing
  `openapi.json` for Postman import.
- Added `tests/idempotency.integration.test.ts` (replay, audit
  single-recording, key reuse, no-key passthrough) and extended
  `tests/health.test.ts` (liveness/readiness, request-id echo, error
  envelope, versioned paths). Updated assertions in auth,
  authorization, private-quotes and portfolio-analysis tests for the new
  error envelope.
- Quick review and verification: all 51 tests pass; TypeScript build and
  ESLint pass; `prisma migrate status` reports 12 applied migrations.

## 2026-12-09 - AI interpretation provider and user activity feed

- Wired the `AIProvider` port into the analysis workflow:
  `PortfolioAnalysisService` accepts an optional provider, maps the
  calculated metrics into `AIProviderInput`, validates the response and
  stores it as the analysis interpretation. `AI_PROVIDER=ollama` selects
  the new `OllamaAIProvider` (`src/infrastructure/ai/`), which calls the
  local Ollama `/api/chat` endpoint with `AI_OLLAMA_MODEL` (fallback
  `OLLAMA_MODEL`, default `qwen3:4b`). Loopback `http://` URLs only,
  128 KB response cap, 90 s timeout, JSON-schema `format`, Zod-validated
  `{summary, risks, recommendations}` output.
- External interpretations are stored with `source: "external"` and always
  carry a non-advisory disclaimer in `recommendations`; any provider
  failure falls back to the deterministic factual interpretation, so
  analysis never fails because the AI layer is unavailable.
  `AI_PROVIDER=deterministic` (default) keeps the existing built-in
  interpretation unchanged.
- Added `GET /api/activity-events`: authenticated users read only their
  own audit trail (actor `userId` OR `User`-entity events such as
  `AUTH_REGISTER`) via the new `subjectUserId` query field; the `userId`
  filter is ignored on this endpoint. This is the stored history intended
  as context for future AI-driven user-activity analytics.
- Fixed a session race on login: express-session flushes response headers
  before its store write completes, so the first request after login could
  observe a missing session and receive 401. The login handler now awaits
  `session.save()` before responding.
- Added `tests/aiInterpretation.integration.test.ts` (external
  interpretation + disclaimer + deterministic fallback) and
  `tests/activityEvents.integration.test.ts` (own-feed isolation, ignored
  `userId` filter). OpenAPI documents `activity-events` and the widened
  interpretation `source` enum; `env.ts` validates `AI_PROVIDER` as an
  enum and `AI_OLLAMA_MODEL` as optional.
- Quick review and verification: all 53 tests pass; TypeScript build and
  ESLint pass; no schema migration was required.

## 2026-12-09 - AI user-activity insights

- Added `UserActivityInsightsService` (`src/application/activity/`)
  powering `GET /api/activity-events/insights`: aggregates the session
  user's portfolios and positions, completed-analysis totals, averages of
  the latest analysis metrics per portfolio (period/annualized return,
  volatility, Sharpe, VaR 95%, diversification), audit-event counts by
  action and first/last activity timestamps. The event scan is bounded to
  the newest 1000 events and reports `window.truncated`.
- Extended the `AIProvider` port with `explainActivity`, implemented by
  `DeterministicAIProvider` (factual Russian summary) and
  `OllamaAIProvider` (product-analytics prompt over the aggregated stats,
  JSON-schema output `{summary, observations, recommendations}`). External
  narratives always carry the non-advisory disclaimer; provider failures
  fall back to the deterministic narrative.
- Added `PortfolioAnalysisRepository.countCompletedForPortfolio` for
  efficient per-portfolio analysis totals.
- OpenAPI documents the insights path and the `UserActivityInsights` /
  `UserActivityInsightsNarrative` schemas; `openapi.json` regenerated.
- Added `tests/activityInsights.integration.test.ts` covering the
  deterministic narrative with real portfolio+analysis data and the
  external narrative path via an injected provider.
- Quick review and verification: all 55 tests pass; TypeScript build and
  ESLint pass; no schema migration was required.

- Squashed the 19 Prisma migrations into a single baseline
  `20261211000000_init` generated from `schema.prisma` (dev-stage
  baseline; existing databases mark it applied via `migrate resolve`).
  `migration_lock.toml` retained; verified `migrate status` clean
  and no schema drift.

- Code-review fixes: full position liquidation allowed (SELL qty ==
  holding leaves a zero-quantity position; oversell still rejected),
  audit/polling errors routed through the structured logger via injected
  callbacks, FX rates cached per request in portfolio valuation,
  `/docs`+`/openapi.json` disabled in production unless
  `API_DOCS_ENABLED=true`, payment cards capped at 10 per user with
  duplicate-PAN rejection (409/422), and corrupt session payloads
  self-heal instead of returning 500.

- Added `frontend/` � React 19 + Vite + TypeScript + Tailwind v4
  skeleton: session-cookie auth with CSRF-token handling and
  automatic retry, protected routes, sidebar layout, working
  login/register, dashboard, accounts (create account + test
  cards), portfolios list; `/api` proxied to the backend in dev.
  Design-system pass pending approved mockups.
- Frontend: full investor UI — dashboard KPIs, portfolios
  (list/create/detail with valuation, positions, trades,
  rebalancing, benchmark), accounts & cards with deposit/withdraw,
  asset catalog, watchlist, goals, notifications.
- Admin panel (`/admin/*`, ADMIN role only): dashboard with live
  counters and audit feed, user management (create/role/block),
  catalog references (assets/currencies/sectors with tabs),
  market-data sources (CRUD, enable/disable, historical quote
  import, AI mapping suggestions), currency rates (manual + CBR
  sync), benchmark rates sync, corporate actions
  (dividends/splits), audit log with filters. Role-separated
  routing: admins land on /admin, investors on /dashboard.
- Catalog seeded with 16 MOEX-style instruments and 6 sectors;
test assets deactivated.
