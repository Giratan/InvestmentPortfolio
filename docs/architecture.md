# Server architecture

## Status

The project foundation is approved and implementation is in progress.

## Architectural style

The server uses a modular layered architecture:

- `domain` - domain entities and business invariants;
- `application` - use cases and application service contracts;
- `infrastructure` - Prisma/MySQL, external market-data adapters and AI providers;
- `presentation` - Express HTTP API, validation and OpenAPI documentation.

The server is the authority for authentication, authorization, calculations,
persistence and audit records. The frontend is not included at this stage.

## Backend

- Node.js;
- TypeScript;
- Express;
- Zod;
- Prisma;
- MySQL;
- OpenAPI 3.1.

## API contract, observability and operations

- **Versioning**: the canonical API is mounted under `/api/v1`. The
  unversioned `/api` prefix remains as a deprecated compatibility alias
  serving the identical router; new clients must use `/api/v1`. OpenAPI
  documents only the versioned paths. Health probes stay unversioned at
  `/api/health/live` and `/api/health/ready` for orchestrators.
- **Request correlation**: `requestContext` middleware accepts an inbound
  `X-Request-Id` header (validated against `^[A-Za-z0-9._-]{1,128}$`) or
  generates a UUID, echoes it on every response and includes it in error
  bodies and logs.
- **Error contract**: every error response uses
  `{ "error": { "code", "message", "details?" }, "requestId" }`. Codes are
  stable SCREAMING_SNAKE strings (e.g. `PORTFOLIO_NOT_FOUND`,
  `INSUFFICIENT_PERMISSIONS`, `IDEMPOTENCY_KEY_REUSED`); the `ApiError`
  schema is published in OpenAPI. Zod validation failures keep their
  endpoint-specific generic messages and codes.
- **Structured logging**: `src/infrastructure/logging/logger.ts` emits
  single-line JSON (`ts`, `level`, `msg`, structured fields) to stdout /
  stderr. `LOG_LEVEL` (`debug|info|warn|error`, default `info`) filters
  output. `httpLogger` logs method, path, status and duration per request.
  No secrets, passwords or raw uploads are logged.
- **Health probes**: `/api/health/live` reports process liveness;
  `/api/health/ready` runs the configured `readinessCheck` (a `SELECT 1`
  against MySQL in production wiring) and returns 503 when dependencies
  are unavailable. `/api/health` remains a combined legacy probe.
- **Startup configuration**: `loadServerEnv` (`src/infrastructure/config/env.ts`)
  validates `PORT`, `NODE_ENV`, `LOG_LEVEL`, `TRUST_PROXY_HOPS`,
  `AI_PROVIDER`, `MARKET_DATA_MAPPING_ASSISTANT`, `OLLAMA_BASE_URL` and
  `OLLAMA_MODEL` with Zod at boot; `SESSION_SECRET` and `DATABASE_URL`
  keep their dedicated validators. Invalid configuration fails fast with
  a readable issue list.
- **Idempotency**: `Idempotency-Key` (1–128 chars) is honored on
  `POST /api/v1/portfolios/{id}/analysis`,
  `POST /api/v1/market-data/assets/{assetId}/quotes/import` and
  `POST /api/v1/assets/{assetId}/private-quotes/import`. Records are scoped
  per user+method+route+key in `IdempotencyRecord`; a repeated key with an
  identical payload replays the stored status/body without re-executing
  side effects (no duplicate audit events), a different payload returns
  `IDEMPOTENCY_KEY_REUSED` (422), and a fresh in-flight duplicate returns
  `IDEMPOTENCY_IN_PROGRESS` (409). Pending records expire after two
  minutes so crashed executions can be retried.
- **Transactions**: multi-write paths are atomic — portfolio create/replace
  and quote imports run inside `$transaction`, analysis snapshots and
  reports are single nested `create` statements, and market-data polling
  commits a full cycle atomically.
- **Pagination**: unbounded collections (audit events, analysis history,
  user administration, catalog asset search) use keyset/cursor pagination;
  there is no offset-based paging left.

## AI module

AI integration is represented by the `application/ports/AIProvider.ts`
boundary. `DeterministicAIProvider` is the current infrastructure adapter and
provides a rules-based interpretation module. A vendor adapter can be added
without exposing its SDK or credentials to the application layer.

`AI_PROVIDER` selects the analysis-interpretation provider:

- `deterministic` (default): `PortfolioAnalysisService` keeps its built-in
  factual Russian interpretation; no external calls are made.
- `ollama`: `OllamaAIProvider` sends the calculated metrics (never portfolio
  contents or user data) to the local Ollama `/api/chat` endpoint at
  `OLLAMA_BASE_URL` using `AI_OLLAMA_MODEL` (falling back to `OLLAMA_MODEL`,
  default `qwen3:4b`). The adapter accepts loopback `http://` URLs only,
  requests JSON-schema-shaped output (`summary`, `risks`,
  `recommendations`), bounds the response size and times out after 90 s.
  The resulting interpretation is stored with `source: "external"` and always
  ends with a non-advisory disclaimer. Any provider failure — unreachable
  service, invalid JSON, schema mismatch — falls back to the deterministic
  interpretation, so analyses never fail because the AI layer is down.

User activity history is available to authenticated users through
`GET /api/activity-events`, which reuses the audit-event query shape but
forces the subject to the session user (matching both `userId` actor events
and `User`-entity events such as `AUTH_REGISTER`). The `userId` query filter
is ignored on this endpoint so it cannot be used to read other users' feeds.

`GET /api/activity-events/insights` (`UserActivityInsightsService`) turns that
history into user-facing statistics: portfolio/position counts, completed
analysis totals, per-latest-analysis metric averages (period/annualized
return, volatility, Sharpe, VaR 95%, diversification), event counts by action,
first/last activity timestamps and a bounded window flag (max 1000 newest
events). The `AIProvider.explainActivity` method produces the narrative:
with `AI_PROVIDER=ollama` the local model summarizes engagement patterns
(product-analytics prompt, never investment advice); otherwise — and on any
provider failure — a deterministic factual Russian summary is returned.
External narratives always end with the same non-advisory disclaimer.

The market-data mapping assistant is independently selectable through
`MARKET_DATA_MAPPING_ASSISTANT`. Its default remains deterministic. Setting it
to `ollama` uses the local Ollama chat API at `OLLAMA_BASE_URL` with
`OLLAMA_MODEL`; the adapter accepts loopback URLs only. Qwen3 proposes paths
from an administrator-supplied sample, the server validates every proposed
path, and a user with the ADMIN role must still approve the mapping. The model
does not perform portfolio calculations.

On Windows, `npm run setup:ollama` runs `scripts/setupOllama.ps1`. It installs
Ollama through winget only if the runtime is missing, starts its local API when
needed, downloads `qwen3:4b` only when absent, and updates only the Ollama
mapping settings in `.env`. The API server and Ollama must run on the same
device for this local-only configuration; after setup, restart the API.

## Local database

MySQL is installed locally and is the active relational database. The local
database name is `investmentportfolio`; create it with `utf8mb4` character
support, then copy
`.env.example` to `.env` and replace `USERNAME` and `PASSWORD` with the local
MySQL account values. Run `npm run db:migrate -- --name init` and
`npm run db:seed` before starting the API with `npm run dev`.

The server validates the MySQL URL and connects before opening its HTTP
listener; it disconnects Prisma on shutdown. Do not commit `.env` or use
development credentials in production.

## Authentication and authorization

- Accounts use server-side sessions stored in MySQL. The browser receives only
  an opaque, signed `HttpOnly`, `SameSite=Lax` cookie; session identifiers are
  SHA-256 hashed in the database.
- Session cookies last 30 minutes of inactivity and authenticated sessions
  have a 12-hour maximum lifetime. Login rotates the session identifier;
  logout destroys the server-side session. Deactivating a user prevents their
  next authenticated request.
- Passwords are hashed with Argon2id. Public registration always assigns the
  `INVESTOR` role. Administrators manage accounts through `/api/users`:
  `GET` lists users with `search`, `role`, `isActive` and cursor filters;
  `POST` creates an account with an explicit `INVESTOR` or `ADMIN` role;
  `PATCH /api/users/{id}` updates `displayName`, `role` or `isActive`.
  Passwords still require at least 12 characters and are never returned.
  Deactivation is immediate: `getActiveUser` re-checks `isActive` on every
  authenticated request, so existing sessions lose access on their next call.
  An administrator cannot deactivate or demote their own account, which
  prevents locking every administrator out. `npm run admin:create` remains
  the bootstrap path for the first administrator.
- Mutating requests require a synchronizer CSRF token from
  `GET /api/auth/csrf-token`, sent as `x-csrf-token`. Tokens rotate at login.
- Login and registration have IP-based rate limits. If requests pass through
  a reverse proxy, set `TRUST_PROXY_HOPS` to the exact trusted proxy count;
  leave it at `0` for direct local access. Production cookies require HTTPS.
- Login persists the regenerated session explicitly before responding:
  express-session flushes response headers before its store write completes,
  so an immediate post-login request could otherwise observe a missing
  session and be rejected once.
- The included rate limiter uses in-memory counters for the current single
  server process. Before running multiple API instances, replace its store
  with a shared backend.
- `SESSION_SECRET` must be a random value of at least 32 bytes. Rotating it
  invalidates existing browser sessions.

## Audit trail

- `AuditEvent` records significant authentication and user-data changes:
  registration, login success/failure, logout, portfolio create/update/delete,
  completed analyses, generated reports, shared and private quote imports,
  administrator catalog changes, market-data source changes and benchmark-rate
  synchronization. Events store the acting user (when authenticated), client
  IP, user agent, action, entity reference and a small JSON detail object.
- Audit writes happen after successful operations in the presentation layer
  through `AuditService`, which delegates to the `AuditEventRepository` port.
  Recording failures are logged and never change the HTTP response, so audit
  storage problems cannot break user workflows; they also cannot silently
  drop the response itself.
- Records must never contain passwords, session/CSRF tokens, secrets or raw
  uploaded documents; imports record only counters such as `importedCount`.
- `GET /api/audit-events` is administrator-only and supports `userId`,
  `action`, `entityType` and `from`/`through` date filters with keyset cursor
  pagination (default 50, maximum 100), ordered newest first.

## Asset catalog

Authenticated users can read supported asset types, currencies, sectors and
active assets. Administrators can add currencies and sectors, create assets,
and activate/deactivate assets. Asset types are fixed by the domain enum;
currency and sector identity records are not deleted or renamed through the
API, preserving references from portfolios and historical records. Asset
search supports bounded cursor pagination; inactive assets are visible only
to administrators.

## Portfolio management

- `/api/portfolios` exposes authenticated create/list/read/replace/soft-delete
  operations. A user can access only their own portfolios; an unowned or
  deleted portfolio is reported as not found.
- Creation and replacement submit the complete position set atomically. Each
  portfolio must contain 1–100 positions referencing distinct active assets;
  each positive position weight is stored at four decimal places and weights
  must total exactly 100%.
- Quantity and purchase price are positive decimal strings stored as MySQL
  `Decimal(24,8)`. Portfolio writes never accept a user ID from the request;
  ownership comes from the authenticated server-side session.
- Portfolio responses are marked `Cache-Control: no-store`. Deletion keeps
  the record and its positions for referential integrity; deleted portfolios
  are excluded from normal reads.
- `Portfolio.investedAmount` is the portfolio-currency cash balance: it
  grows on account payouts and SELL proceeds, shrinks on account
  investments and BUY settlements. It is maintained only by account
  transfers and `PortfolioTrade` executions, never by direct portfolio
  writes.
- `PortfolioTrade` records BUY/SELL executions against existing positions
  (asset must already be a portfolio position; weights remain the target
  allocation used by analysis). Settlement is atomic: invested-amount and
  position-quantity guards make overdrafts and oversells fail with 422,
  and BUY recomputes weighted-average `purchasePrice` inside the same
  transaction. Cross-currency trades freeze an FX snapshot from
  `CurrencyRate` on the execution date.
- `GET /api/portfolios/{id}/valuation` marks positions to market using the
  latest close (private user quotes preferred over shared at equal or
  newer dates), converts values to portfolio currency at the fixing on the
  quote date, and reports market value, cost basis, unrealized P&L and
  total portfolio value (`investedAmount` + securities value).
- `GET /api/accounts/statement/export` streams the transaction journal as
  CSV (max 5000 rows).

## Accounts and payments (test mode)

- Each user may own at most one `Account` in a single currency chosen at
  creation; `cashBalance` is `Decimal(24,8)` and every balance change flows
  through `AccountTransaction` + `LedgerEntry` records inside one Prisma
  transaction (`PrismaAccountRepository.applyOperation`). Balance debits are
  guarded by `updateMany ... gte` so overdrafts fail atomically with 422.
- `PaymentCard` stores only brand, last4, a masked PAN and a SHA-256 PAN hash;
  the full number is never persisted. Registration enforces Luhn validation.
  Known sandbox PANs are classified as test cards with a simulated card-side
  `testBalance`; other valid PANs register as non-test instruments whose
  deposits are rejected (`LIVE_PAYMENTS_UNSUPPORTED`). Blocked cards cannot
  transact.
- Portfolio transfers move funds between `cashBalance` (account currency)
  and `Portfolio.investedAmount` (portfolio base currency). Cross-currency
  legs resolve the latest `CurrencyRate` fixing on or before the operation
  date — direct pair preferred, inverse pair transparently inverted — and
  freeze the full snapshot (amount, currency, rate, rateDate, source,
  direction) on the transaction for auditability.
- `CurrencyRate` fixings are admin-managed: manual entries
  (`source=MANUAL`) via `POST /api/currency-rates`, or daily sync from the
  Central Bank of Russia (`POST /api/currency-rates/sync`,
  `source=CBR`) through the `CurrencyRateProvider` port — same provenance
  pattern as benchmark rates.

## Engagement features

- `CorporateAction` records announced DIVIDEND/SPLIT events per asset
  (admin-managed, `GET/POST/DELETE /api/corporate-actions`).
  `GET /api/corporate-actions/portfolios/{id}/dividends` summarizes upcoming
  dividends per position: expected amounts use the stored quantity, are
  converted to portfolio currency at the `CurrencyRate` fixing on the
  ex-date, and yield-on-cost divides expected annual dividends by
  `purchasePrice`.
- `GET /api/portfolios/{id}/rebalancing` compares each position's market-value
  weight (securities-only base, cash excluded) against its target `weight`
  and suggests BUY/SELL quantities/amounts; drift below 0.01% yields HOLD.
- `Watchlist`/`WatchlistItem` are per-user collections of assets; reads
  enrich items with the latest close (private quotes preferred over shared).
- `Goal` tracks PORTFOLIO_VALUE (progress from valuation totals) or
  MONTHLY_INCOME (progress from expected annual dividend income ÷ 12);
  progress reports `percentComplete` and a coarse `onTrack` flag.
- `Notification` is a per-user inbox with `dedupeKey` uniqueness; events are
  generated lazily via `POST /api/notifications/generate` (currently
  dividend-upcoming within 14 days). Manual `notify()` is available for
  future producers.
- `GET /api/portfolios/{id}/benchmark` reports unrealized return percent,
  the latest official benchmark annual rate for the portfolio currency and
  a spread; `spreadPercent` mixes a cumulative return with an annual rate —
  treat it as an approximate comparison, not a like-for-like metric.
- `GET /api/portfolios/{id}/trades/export` streams trades as CSV
  (≤5000 rows, quoted cells, FX columns included).
- `PortfolioTrade.realizedProfitLoss` is computed at SELL execution:
  proceeds minus `quantity × purchasePrice` converted at the trade's FX
  snapshot (weighted-average cost). `GET /api/portfolios/{id}/tax-report`
  aggregates trades, expected dividends and portfolio cash flows for a
  period with totals; `/tax-report/export` renders the trades as CSV.

## Portfolio analysis

- `POST /api/portfolios/{id}/analysis` returns a clearly labeled
  `fixed_weight_rebalanced_scenario`: stored position weights are reapplied at
  each synchronized quote date. This is a strategy simulation, not the
  investor's realized historical performance; the current data model does not
  store a buy/sell transaction ledger.
- Each completed run is stored with its exact response snapshot, including
  methodology, position weights, quote-source names, assumptions and metrics.
  `GET /api/portfolios/{id}/analyses` lists a user's completed snapshots in
  newest-first order; ownership is checked against the parent portfolio.
- The scenario uses simple close-to-close asset returns weighted by the
  portfolio's current weights, compounded over the requested period. It
  requires at least 253 matching daily close dates (252 return observations)
  and rejects ranges where assets do not have quotes for the same dates; it
  does not silently drop mismatched dates or fill missing prices.
- Annualized return compounds the scenario return at 252 observed intervals
  per year. Annualized volatility uses sample standard deviation multiplied
  by `sqrt(252)`. Sharpe uses the mean differential return for each quote
  interval, divided by sample portfolio-return volatility and annualized by
  `sqrt(252)`. Manual mode converts the supplied annual rate to 252 equal
  compounding periods, preserving legacy behavior. Benchmark mode uses the
  source fixing applicable to each interval. Annualization assumes
  uncorrelated observations, as discussed in Sharpe's paper.
- One-interval 95% historical VaR is the nearest-rank lower 5th percentile of
  the 252 or more scenario returns, reported as a non-negative loss fraction.
  The one-year minimum is an application quality threshold, not a universal
  regulatory cutoff; historical VaR does not estimate worst-case loss.
  Concentration is HHI of position weights on a 0-to-1 scale; the
  diversification field is its simple complement, not a standalone
  regulatory metric.
- Each successful synchronous calculation is persisted as `COMPLETED`;
  validation failures are not stored. The complete
  response snapshot is saved as JSON alongside queryable result columns.
  `GET /api/portfolios/{id}/analyses` returns snapshots newest first, with
  cursor pagination (default 20, maximum 100). Analysis reads historical quotes
  already stored from configured market-data sources. It does not browse
  arbitrary websites or fetch untracked prices during each calculation,
  keeping results reproducible and source-aware.
- A deterministic Russian-language interpretation is stored with each new
  completed run. It summarizes calculated values and states methodological
  caveats; it emits no investment recommendations and does not call an AI
  provider. Older analyses without an interpretation return `null`.
- `POST /api/portfolios/{id}/analyses/{analysisId}/reports/html` generates an
  HTML attachment exclusively from the saved analysis snapshot and its stored
  interpretation, then archives the rendered document in `Report.contentJson`.
  Dynamic text is HTML-escaped.
- `POST /api/portfolios/{id}/analyses/{analysisId}/reports/docx` uses the same
  report content model and persists the generated DOCX as base64 in the
  existing `Report.contentJson`. The DOCX generator is an infrastructure
  adapter; it has no browser/Chromium runtime requirement.
- `POST /api/portfolios/{id}/analyses/{analysisId}/reports/pdf` renders the same
  report content with `pdfmake` and its bundled Roboto fonts, including Cyrillic
  glyphs. It persists PDF bytes as base64 in `Report.contentJson`; local file
  and URL access are denied except for the known bundled font files. `pdfmake`
  requires Node.js >=20.19. HTML, DOCX and PDF can be re-downloaded through
  owner-scoped report routes.
- The formulas follow William Sharpe's ex-post differential-return definition
  and time-period caveats, the U.S. DOJ's sum-of-squared-shares definition of
  HHI, and the historical VaR ranking approach and sample-size cautions
  described by Investopedia. References:
  [Sharpe, The Sharpe Ratio](https://web.stanford.edu/~wfsharpe/art/sr/sr.htm),
  [U.S. DOJ, Herfindahl-Hirschman Index](https://www.justice.gov/atr/herfindahl-hirschman-index),
  [Investopedia, Value at Risk](https://www.investopedia.com/terms/v/var.asp).

### Benchmark-rate imports and approved Sharpe integration policy

- Use currency-specific overnight benchmarks: RUB — RUONIA (Bank of Russia),
  USD — SOFR (Federal Reserve Bank of New York), EUR — €STR (European Central
  Bank). These are distinct market benchmarks, not identical or guaranteed
  risk-free investments; analyses must retain and display the selected
  benchmark's identity and source provenance.
- Implemented: `BenchmarkRateObservation` stores currency, source code,
  effective date, annualized percentage, `fetchedAt` and official source URL,
  separately from asset quotes. A source publication timestamp is not stored:
  the three feeds do not expose one consistently through the current adapters.
  Administrator-only endpoints list and synchronize observations; source URLs
  and hosts are fixed in the adapters, and arbitrary endpoints/credentials are
  not accepted. The inclusive synchronization range is limited to 1,830 days
  and cannot end in the future.
- The fixed-source HTTPS adapters parse Bank of Russia RUONIA HTML, New York
  Fed SOFR JSON and ECB €STR CSV. They bound response size and request time,
  reject redirects, and reuse the public-address DNS guard used by market-data
  requests. Source retrieval can temporarily fail; synchronization reports an
  explicit error and can be retried by an administrator.
- Analysis integration is implemented. Existing requests without
  `riskFreeRateMode` remain in manual mode; `riskFreeRateMode: "benchmark"`
  explicitly selects the currency-specific feed and must omit
  `annualRiskFreeRate`. Manual mode still requires that annual rate. Unsupported
  currencies, missing observations and observations stale by more than seven
  calendar days fail with 422; the server never falls back to manual mode.
- A fixing is treated as applying from its effective date until the next
  fixing. The accrual factor for each fixing period is
  `1 + annualRatePercent / 100 * yearFraction`, compounded across successive
  fixing periods. RUONIA uses actual/actual year fractions: each accrual day
  in `(T,t]` contributes `1/366` in a leap year or `1/365` otherwise, matching
  the Bank of Russia's index formula. SOFR and €STR use ACT/360. Weekend and
  holiday calendar days accrue at the previous fixing. Freshness is checked
  through the last accrual day.
- Sharpe subtracts each interval's accrued benchmark return from that
  interval's portfolio return. Sharpe and volatility retain the existing
  `sqrt(252)` observation-based annualization. The saved analysis snapshot
  includes the selected source, currency, day-count basis and every applied
  fixing with its rate, official URL and fetch timestamp. HTML, DOCX and PDF
  reports include the same fixing provenance. Existing snapshots with the
  earlier numeric day-count field remain readable and retain their original
  assumption label.
- The Bank of Russia's index methodology (section 2.1, formula 1) confirms the
  leap-year split above and states that its index calculation compounds on
  RUONIA calculation days, while weekends and other non-calculation days use
  simple interest. The implementation compounds each fixing period and uses
  simple calendar-day accrual over a carried fixing.
- Legacy requests with `annualRiskFreeRate` and no mode remain manual.
  Benchmark mode is explicit; missing/stale benchmark history returns a clear
  validation error, and the caller can separately rerun in manual mode.
- Official source references:
  [Bank of Russia RUONIA methodology](https://www.cbr.ru/hd_base/ruonia/method/)
  and [RUONIA history](https://www.cbr.ru/hd_base/ruonia/dynamics/);
  [RUONIA index methodology PDF](https://www.cbr.ru/Content/Document/File/135651/Meth_ruonia_20220429.pdf);
  [NY Fed SOFR](https://www.newyorkfed.org/markets/reference-rates/sofr)
  and its [rates API](https://markets.newyorkfed.org/api/rates/secured/sofr/search.json);
  [ECB €STR overview](https://www.ecb.europa.eu/stats/financial_markets_and_interest_rates/euro_short-term_rate/html/eurostr_overview.en.html)
  and [ECB Data API](https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?format=csvdata).
  Calculation references:
  [NY Fed SOFR methodology](https://www.newyorkfed.org/markets/reference-rates/additional-information-about-reference-rates)
  and [ECB €STR overview and methodology links](https://www.ecb.europa.eu/stats/financial_markets_and_interest_rates/euro_short-term_rate/html/eurostr_overview.en.html).

## Historical market quotes

Administrators can import up to 500 daily OHLCV quote records for an asset in
one atomic request. Importing an existing asset/date pair refreshes that
record, making ingestion repeatable. Authenticated users can read an asset's
quotes for an inclusive date range; results are ordered by trading date and
serve as the historical input for server-side analysis. Prices and volume are
accepted as decimal strings to preserve MySQL precision, and invalid OHLC
relationships are rejected. This is currently a normalized administrative
import endpoint, not an external API integration.

Daily shared quotes now retain a source record. If multiple enabled sources
provide the same asset/date, analysis reads the source with the lowest
configured priority value; ties are resolved by source code. The built-in
administrator import is the initial source.

The `Quote` model represents daily data only (`tradeDate` is a SQL date).
`RealtimeQuote` is separate timestamped storage for a normalized last price
and optional bid/ask values.

Authenticated users can preview and import private historical quotes through
`POST /api/assets/{assetId}/private-quotes/preview` and
`POST /api/assets/{assetId}/private-quotes/import`. The request body is raw
UTF-8 `text/csv` (maximum 1 MB) with exactly
`tradeDate,openPrice,closePrice,highPrice,lowPrice,volume`; up to 500 quote rows
are accepted. Preview reports row-level validation errors and up to ten sample
rows without writing data. Import validates the complete CSV before an atomic
user-scoped upsert; duplicate dates within a file are rejected, while re-import
updates only that user's row for the date. Raw CSV is not persisted.

`PrivateHistoricalQuote` stores the owner separately from shared `Quote`
records. During analysis, enabled shared quotes win for each asset/date and
the owner's private data fills only missing dates. Private rows are queried
only after portfolio ownership has been checked and never enter the shared
market-data feed. The result snapshot records `USER_UPLOAD` when those rows
contribute.

## Market-data ingestion

- Administrators can configure standard HTTPS/JSON providers through
  `/api/market-data/sources`, using a URL template containing `{ticker}` and
  a per-source polling interval. New sources start disabled.
- Provider credentials are not accepted or stored as API payload values.
  Configuration references an environment variable; a provider cannot be
  enabled with a missing credential or without an approved mapping profile.
- `MarketDataMappingAssistant` defaults to deterministic field-name matching
  and can optionally use the local Ollama adapter configured through
  `MARKET_DATA_MAPPING_ASSISTANT`. Both return candidate JSON paths and
  ambiguity information from a bounded sample; the server validates paths,
  and an administrator applies or edits a versioned mapping profile.
- The server polls each enabled provider at its configured interval, using its
  approved mapping and deterministic validation. Each ticker request has a
  timeout and bounded JSON response; a provider can cover up to 1,000 active
  assets per cycle, with at most five requests in flight. A provider requiring
  custom authentication, pagination or transport may need a dedicated adapter.
- Quotes from a cycle are committed atomically only after every active asset
  response validates. Failures leave existing quotes untouched and update
  administrator-visible polling status on the provider record.
- The polling adapter validates resolved destination IPs at request time and
  guards against DNS rebinding before making outbound requests.
- The HTTP adapter does not follow redirects, rejects private/reserved
  destination addresses, and reads only bounded JSON responses. Polling leases
  prevent overlapping work across server instances; the configured interval
  is measured from the end of a completed cycle.
- If a provider's response shape changes or validation fails, reject that
  batch, mark the provider as needing attention and expose a stable error code
  to administrators; no outbound notification channel is connected yet.
- A user's uploaded quote document is a private fallback for that user's
  analysis. It must not overwrite shared market quotes. File parsing should
  provide a preview and validation before the user applies it.
- Users can inspect per-asset quote coverage and request provider fetches
  themselves: `GET /api/market-data/assets/{id}/quotes/coverage` reports
  covered trading dates per source contour (shared by source, private
  USER_UPLOAD) plus `analysisReady` (>= 253 effective dates), and
  `POST /api/market-data/assets/{id}/quotes/fetch` accepts `period`
  (1Y/3Y/5Y/MAX) or an explicit `from`/`through` range. The fetch walks all
  enabled providers that have `historicalQuoteMapping`, in priority order,
  upserts each provider's quotes under its own provenance, and reports
  per-source `imported`/`empty`/`error` outcomes — mirroring the
  fallback-chain pattern used by commercial portfolio apps.
- Daily OHLCV history can be pulled from a configured provider through
  `POST /api/market-data/sources/{id}/historical-quotes/import`. The provider's
  approved mapping profile may carry an optional `historicalQuoteMapping`
  block (tradeDate/open/close/high/low/volume JSON paths); the endpoint
  template may use `{ticker}`, `{from}` and `{through}` placeholders.
  `JsonApiHistoricalMarketDataProvider` implements the `MarketDataProvider`
  port over the same SSRF-hardened HTTPS transport as realtime polling, and
  `HistoricalQuoteImportService` re-validates every record before an atomic
  upsert keyed by the provider as quote source.
- Provider activation credentials support three env-backed schemes:
  `BEARER_TOKEN_ENV` (Authorization header), `API_KEY_HEADER_ENV` (custom
  header) and `API_KEY_QUERY_ENV` (query parameter named by
  `credentialHeaderName`, injected from the env var at request time — never
  stored in the template, which still rejects secret-looking query keys).

## Deferred integrations and extension points

- **Market data:** `application/ports/MarketDataProvider.ts` is implemented
  by `JsonApiHistoricalMarketDataProvider` for JSON/HTTPS sources configured
  through the provider admin API. Non-JSON or non-HTTP vendor protocols would
  need a new adapter behind the same port.
- **External AI:** `application/ports/AIProvider.ts` is the provider boundary.
  `DeterministicAIProvider` is the default; `OllamaAIProvider` targets a
  loopback Ollama service and `OpenAiCompatibleAIProvider` targets any
  OpenAI-compatible `/chat/completions` endpoint (paid APIs supported via
  `AI_PROVIDER=openai` + `AI_API_BASE_URL`/`AI_API_KEY`/`AI_API_MODEL`). All
  external calls degrade gracefully to deterministic output on failure.
- **Message broker:** no broker port is currently defined. If asynchronous
  consumers are introduced, add explicit event contracts and a transactional
  outbox before connecting a broker, so database writes and event delivery
  cannot silently diverge.
- **Microservices:** keep capabilities in the modular monolith for now. Define
  explicit application ports between capabilities before splitting one into a
  separately deployed service, and do so only when independent scaling,
  ownership or deployment requirements justify the operational cost.

## Modernization backlog (commercial-grade hardening)

The backend is functionally complete for the assignment scope. The items below
raise it toward a production/commercial bar. Ordered by value-to-effort; do
not start client work until the chosen subset is done.

### Remaining hardening (commercial-grade backlog)

Completed and removed from this list: error contract, request IDs,
structured logging, health probes, startup env validation, API versioning,
transactionality audit, idempotency keys, pagination consistency and the
OpenAPI export (`npm run openapi:export` writes `openapi.json`, importable
into Postman directly or via the live `/openapi.json` endpoint).

- **Rate-limit backend**: the in-memory limiter is single-process; before
  running multiple API instances, swap it for a shared store (Redis)
  behind the same interface.
- **Background workers**: market-data polling runs in-process via
  `MarketDataPollingWorker` with DB leases; moving it to a dedicated
  worker process/queue (e.g. BullMQ) is a deployment decision.
- **OpenTelemetry** traces/metrics and a Prometheus `/metrics` endpoint.
- **Machine credentials**: API keys or OAuth2 client-credentials for
  non-browser clients alongside cookie sessions.
- **Account lifecycle**: full user deletion/anonymization flow
  (GDPR-style) with a data-retention policy; today only `isActive`
  deactivation exists.
- **Data export**: user-facing export of portfolios/analyses.

### Explicitly out of scope (record decision)

- Excel quote import — CSV only, unless the report requirement changes.
- Investment recommendations / smart advice — deterministic interpretation
  with methodological caveats is the implemented scope.
- Trading, broker integration, real-time market data feeds.

## Initial API

All versioned endpoints are prefixed with `/api/v1` (the `/api` alias is
deprecated). Unversioned operations endpoints: `GET /api/health/live`,
`GET /api/health/ready`, `GET /api/health`, `GET /openapi.json`, `/docs`.

- `GET /api/v1/auth/csrf-token`, `POST /api/v1/auth/register`,
  `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`;
- `GET /api/v1/audit-events` (admin, filtered keyset pagination);
- `GET|POST /api/v1/users`, `PATCH /api/v1/users/{id}` (admin);
- authenticated catalog reads at `/api/v1/catalog/*`; administrator writes
  for currencies, sectors and assets;
- authenticated, user-owned portfolio create/list/read/replace/soft-delete,
  analysis runs (`POST /api/v1/portfolios/{id}/analysis`, idempotent),
  analysis history and HTML/DOCX/PDF report generation/download under
  `/api/v1/portfolios/*`;
- authenticated historical quote reads at
  `/api/v1/market-data/assets/{assetId}/quotes`; administrator quote imports
  (idempotent);
- private CSV quote preview/import at
  `/api/v1/assets/{assetId}/private-quotes/*` (import idempotent);
- administrator benchmark-rate list/sync at
  `/api/v1/market-data/benchmark-rates/{currencyCode}*`;
- administrator provider configuration and mapping suggestions at
  `/api/v1/market-data/sources*`;
- Swagger UI at `/docs`.
