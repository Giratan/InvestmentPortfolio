# Стресс-тест и проверка покрытия API — InvestmentPortfolio backend

**Дата:** 2026-12-10 · **Стенд:** реальный сервер `src/main.ts` (tsx), MySQL `investmentportfolio`, `TRUST_PROXY_HOPS=1`, `AI_PROVIDER=deterministic`
**Скрипт:** `scripts/stressTest.ts` · **Результаты (machine-readable):** `docs/stress-results-b3686d43.json` · **Лог прогона:** вывод консоли (полный listing эндпоинтов ниже)

## Методология

Четыре фазы против живого HTTP-сервера:

1. **Functional sweep** — последовательный обход ~70 эндпоинтов всех роутеров (auth, catalog, accounts, cards, deposits/withdrawals/transfers, portfolios, trades, valuation, rebalancing, benchmark, analysis, reports html/docx/pdf, activity, audit, watchlists, goals, notifications, corporate actions, currency rates, benchmark rates, market-data providers, quotes import/fetch, private quotes CSV). Для каждого проверяется ожидаемый HTTP-статус и корректность данных (баланс, realizedP&L, idempotency).
2. **User journey** — полный цикл одного пользователя: счёт → карта → депозит → портфель → трансфер → BUY/SELL → valuation → ребалансинг → бенчмарк → анализ → отчёты → watchlist → цель → уведомления → дивиденды → tax-report → экспорт.
3. **Race conditions** — конкурентные запросы на денежные операции и идемпотентность.
4. **Load** — 24 виртуальных пользователя (у каждого своя сессия, свой портфель, свой X-Forwarded-For для per-IP rate-limit): read storm 576 запросов, trade storm 96 сделок, 24 параллельных generate уведомлений, mixed journey 12 пользователей.

## Итог

**79/79 проверок пройдено.** Ни одного 5xx на пользовательских сценариях; все доменные отказы — корректные 4xx.

### Ключевые метрики (p50 / p95 / max, мс)

| Сценарий | n | Статусы | p50 | p95 | max |
|---|---|---|---|---|---|
| Read storm (catalog/portfolios/valuation/notifications/watchlists/goals/accounts) | 576 | 200:504, 404:72* | 456 | 768 | 804 |
| Trade storm (BUY/SELL по своим портфелям) | 96 | 201:96 | 89 | 112 | 116 |
| Notification generate (ленивый генератор, конкурентно) | 24 | 200:24 | 75 | 82 | 83 |
| Mixed journey (8 эндпоинтов × 12 пользователей) | ~96 | 200/201 | 33–79 | ≤82 | 82 |
| Login (argon2 verify) | 27 | 200:27 | 70 | 137 | 137 |
| Register | 1 | 201 | 35 | — | 35 |
| Idempotent deposit replay | 20 same-key | 201:1, 409:19 | 158 | 173 | 176 |

*404 в read storm — `GET /api/accounts` для load-пользователей без счёта: корректный доменный отказ (счёт создаётся лениво по `POST /api/accounts`), не ошибка.

Фазовые тайминги: read storm ≈1.9 c, trade storm ≈0.7 c, notifications ≈0.08 c, journey ≈0.37 c.

## Проверки корректности (выборка)

- **Идемпотентность exactly-once:** 20 конкурентных депозитов с одним `Idempotency-Key` → ровно одно зачисление (`delta=100.00`), 19 ответов 409 `IDEMPOTENCY_IN_PROGRESS`.
- **Деньги не уходят в минус:** конкурентные BUY на исчерпание `investedAmount` → успехи+отказы согласованы, `investedAmount ≥ 0` после гонки; oversell → максимум 1 успех из 8; овердрафт-вывод → 422; повторная сделка с тем же ключом → реплей без двойного эффекта.
- **Rate limit:** 12 логинов с одного IP → 10×401 + 2×429 `RATE_LIMITED` (окно 15 мин, лимит 10).
- **Авторизация:** неавторизованные → 401; инвестор к admin-эндпоинтам → 403; чужой портфель → 404 (без утечки существования).
- **Отчёты:** analysis → HTML (2.9 KB) / DOCX (10.5 KB) / PDF (37 KB) генерируются и скачиваются; tax-report JSON+CSV содержат `realizedProfitLoss`; statement/trades CSV экспортируются.
- **Реальные внешние интеграции:** `POST /api/currency-rates/sync` → 200 (живой fetch cbr.ru прошёл, курсы записаны с source=CBR).

## Найденные и исправленные дефекты

### 1. `POST /api/currency-rates/sync` → 500 на валидном ответе ЦБ (ИСПРАВЛЕНО)

**Симптом:** синк официальных курсов падал с 500.
**Причина:** ЦБ возвращает курсы ~30 валют; `PrismaCurrencyRateRepository.upsertRate` бросал generic `Error` для кодов, отсутствующих в каталоге `Currency`, — ошибка не маппилась в HTTP-слой → 500. Дополнительно upsert'ы шли последовательно без фильтрации — частичная запись была возможна.
**Фикс:** в порт `CurrencyRateRepository` добавлен `knownCurrencyCodes()`; `CurrencyRateService.syncOfficialRates` фильтрует fixings по известным валютам каталога до записи; `syncedCount` = фактически сохранённым. Unit-тест расширен (fixing по неизвестной валюте JPY отфильтровывается). После фикса живой sync → **200**.
Файлы: `src/application/ports/CurrencyRateRepository.ts`, `src/infrastructure/currencyRates/PrismaCurrencyRateRepository.ts`, `src/application/currencyRates/CurrencyRateService.ts`, `tests/currencyRateSync.test.ts`.

## Подтверждённые «не баги» (ожидаемые доменные ответы)

- `POST /api/market-data/benchmark-rates/RUB/sync` → **422 `NO_BENCHMARK_RATE_DATA`**: внешний источник RUONIA не отдал данные за запрошенный январь 2025 — корректный fail-closed ответ, не падение.
- `POST .../quotes/fetch` и `historical-quotes/import` → **400**: для актива не настроен включённый market-data provider — ожидаемое поведение.
- `POST /api/auth/register` не создаёт сессию (только `201 {user}`) — логин требуется отдельно; подтверждено тестом.
- `GET /api/benchmark-rates/*` → mount-path `/api/market-data/benchmark-rates` (учтено в скрипте).

## Ограничения прогона

- Нагрузка умеренная (24 пользователя, ~800 запросов суммарно) — это функционально-нагрузочный тест, не бенчмарк ёмкости. Для оценки потолка нужны k6/autocannon с тысячами VU и внешним генератором котировок.
- `load.read` p95 ≈ 770 мс под конкурренцией — вероятно сериализация на Prisma-пуле и тяжёлые join'ы valuation/notification generate; под единственным пользователем те же эндпоинты 10–80 мс. При росте аудитории — кандидаты на оптимизацию (индексы, кэш последней цены, батчинг).
- Один Node-процесс: event loop не блокировался (p99 < 1 c везде), но CPU-bound анализ при массовых запросах будет масштабироваться линейно — задел под воркер уже обсуждался.
- MySQL — единственная точка данных; сессии/идемпотентность/аудит в той же БД показали себя корректно под гонками.

## Рекомендации

1. Держать `scripts/stressTest.ts` в CI как smoke-набор (кроме load-фазы) — он покрывает все эндпоинты и money-race инварианты.
2. Для production-нагрузки: k6-сценарии + `connection_limit` в `DATABASE_URL`, вынос analysis/report generation в фон при необходимости.
3. Опционально: метрики latency по эндпоинтам (p95-алерты) — сейчас только в этом отчёте.
