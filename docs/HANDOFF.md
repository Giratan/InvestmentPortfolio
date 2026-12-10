# Передача работы по InvestmentPortfolio

Последнее обновление: 2026-12-10. Этот документ фиксирует текущее состояние
проекта и служит рабочим контекстом для следующего AI-агента. Перед изменениями
сверить фактическое состояние файлов и БД: этот документ описывает состояние на
дату выше, а не заменяет проверку.

## Дедлайн и экономный режим работы

- Пользователь сообщил: проект нужен к **18 декабря 2026**, а доступный лимит
  AI-кредитов обновится только **1 января 2027**.
- Сокращать нужно повторы и лишний объём, а не качество: не перепроводить уже
  выполненный поиск по методикам, читать HANDOFF/TODO/changes вместо повторного
  восстановления всей истории, за один этап брать только один согласованный
  пункт и группировать связанные правки.
- Перед новой реализацией сверить TODO с исходным документом задания и
  разделить пункты на обязательные к сдаче и отложенные. Не пытаться внедрить
  весь roadmap к дедлайну и не добавлять функции «на всякий случай».
- По коду сохранять обязательные проверки: во время работы запускать целевые
  тесты, после связного этапа — полный `npm test`, `npm run build` и
  `npm run lint`. Не пропускать тесты безопасности/авторизации ради экономии.
- Веб-исследование делать только когда оно нужно для конкретного решения;
  собирать несколько авторитетных источников одним проходом и записывать
  выводы, чтобы не повторять исследование. Не делегировать простые задачи и
  одну непрерывную трассировку; делегировать только крупную независимую работу.
- Если доступны модели с разной стоимостью, использовать более экономичную
  для рутинной документации и простых механических задач, а сильную — для
  архитектурных и финансовых решений, сложной отладки и итогового ревью.
  Результат в любом случае подтверждать кодом, тестами и источниками.
- После каждого этапа обновлять TODO и журнал изменений; при передаче работы
  поддерживать этот handoff актуальным. Не снижать требования к security,
  валидации, обработке ошибок и сохранению финансовой точности.

## Цель и режим работы

- Разрабатывается клиент-серверная система управления инвестиционными
  портфелями, но текущий фокус — качественная серверная основа. Клиентскую часть
  не начинать, пока серверные сценарии и API не стабилизированы.
- Работа ведётся небольшими этапами. Не реализовывать все пункты TODO
  одновременно; перед крупным изменением данных, поведения или архитектуры
  сначала сформулировать предложение и получить решение пользователя.
- Пользователь не считает свои прежние ответы о финансовых формулах
  профессиональным утверждением. Для методик сначала искать надёжные источники,
  объяснять выбранные допущения простым языком и не просить пользователя
  угадывать формулы.
- После каждого изменения кода выполнить краткое ревью тесно связанных
  участков, целевые тесты и соответствующую сборку. Добавить запись в
  `docs/changes.md`, а `docs/TODO.md` оставить синхронизированным.
- Сервер является источником истины для авторизации, валидации, расчётов,
  сохранения и аудита. Слои и границы портов не обходить ради быстрого решения.
- Не помещать секреты из `.env` в код, документацию, вывод команд, тесты или
  примеры. Использовать игнорируемый локальный `.env`; не читать и не раскрывать
  его содержимое без необходимости.

## Расположение и источник истины

- Корень проекта: `InvestmentPortfolio/`.
- Текущий план и очередь: [`TODO.md`](./TODO.md).
- Архитектурное описание: [`architecture.md`](./architecture.md).
- Журнал завершённых изменений: [`changes.md`](./changes.md).
- Этот handoff содержит подробности последнего этапа и незакрытых технических
  ограничений.
- В старых разделах `changes.md` встречается PostgreSQL: это история. Активная
  СУБД сейчас MySQL.
- На момент последней проверки найдено 11 Prisma-миграций; `npx prisma migrate
  status` сообщает, что схема MySQL актуальна. Все 11 применены; reset не
  выполнялся.
- Первичный документ задания, указанный пользователем как вложение
  `4. Пояснительная ... .doc`, не находится в корне/папке проекта или в
  смонтированной папке файлов сессии. До финального определения соответствия
  требованиям попросить пользователя повторно приложить документ; не считать
  имеющийся roadmap полной заменой задания.
- В репозитории не обнаружен `AGENTS.md`. Для конкретного изменения всё равно
  прочитать затрагиваемый код и следовать локальным паттернам.

## Технологии и структура

- Node.js, TypeScript (strict), Express 5, Zod, Prisma 6, MySQL, OpenAPI 3.1.
- Слои:
  - `src/domain` — доменные правила и типы;
  - `src/application` — сценарии и порты;
  - `src/infrastructure` — Prisma и внешние адаптеры;
  - `src/presentation` — Express, Zod-валидация, маршруты и OpenAPI.
- Композиция приложения: `src/main.ts`, `src/presentation/app.ts`.
- OpenAPI хранится в `src/presentation/openapi.ts`; менять его вместе с
  соответствующим endpoint/response.
- Миграции и модель: `prisma/schema.prisma`, `prisma/migrations/`.
- Package scripts: `npm test`, `npm run build`, `npm run lint`,
  `npm run db:generate`, `npm run db:migrate`, `npm run db:deploy`,
  `npm run db:seed`, `npm run setup:ollama`.
- Тесты интеграционные, MySQL-backed; сервер и Prisma создаются через
  `tests/helpers/testServer.ts`. Новые тесты должны удалять только созданные ими
  записи и закрывать сервер.

## Что уже реализовано

1. **Основа API и БД**
   - Express/TypeScript API, Prisma/MySQL, проверка конфигурации и соединения с
     БД до открытия HTTP-порта, обработка graceful shutdown.
   - Общие OpenAPI/Swagger, health endpoint, структурированные ошибки.
   - Seed ролей, типов активов и форматов отчётов.

2. **Аутентификация и роли**
   - Серверные MySQL-сессии, в БД хранится хеш идентификатора сессии.
   - Argon2id, регистрация с ролью `INVESTOR`, администратор создаётся локальной
     командой `npm run admin:create`.
   - CSRF-токены для изменяющих запросов, rate limit на login/register,
     авторизация по ролям. Настройки production cookie требуют HTTPS.
   - Админ-управление пользователями: `GET/POST /api/users`,
     `PATCH /api/users/{id}` (displayName/role/isActive). Self-deactivation и
     self-demotion запрещены; деактивация мгновенно блокирует сессии.
     События `USER_CREATED`/`USER_UPDATED` пишутся в аудит.

3. **Каталог**
   - Чтение типов, валют, секторов и активов; административные операции
     создания/активации, фильтрация и пагинация.

4. **Котировки и источники**
   - Администраторский импорт нормализованных дневных OHLCV котировок и
     авторизованное чтение истории.
   - `Quote` — дневная история с датой и источником; `RealtimeQuote` —
     отдельные timestamped данные. В анализе выбирается включённый источник с
     наименьшим числом `priority`; при равенстве — лексикографически по `code`.
   - Администратор настраивает HTTPS/JSON источники, интервалы polling и
     mapping. Mapping предлагается детерминированным помощником или локальным
     Ollama, но профиль должен быть проверен и одобрен администратором.
   - Polling пишет realtime-котировки атомарно, с таймаутами, ограничением
     параллелизма, DNS/SSRF-защитой и состоянием ошибок.
   - Дневную историю теперь можно забирать и из провайдера:
     `POST /api/market-data/sources/{id}/historical-quotes/import`
     (`HistoricalQuoteImportService` + `JsonApiHistoricalMarketDataProvider`,
     порт `MarketDataProvider`). В `mappingProfile` добавлен необязательный
     блок `historicalQuoteMapping` (JSON-пути tradeDate/OHLCV); шаблон URL
     поддерживает `{ticker}`, `{from}`, `{through}`. Административный CSV-импорт
     сохраняется как fallback с provenance `ADMIN_IMPORT`.
   - Пользователь может смотреть покрытие котировок и сам запускать
     загрузку: `GET .../quotes/coverage` (даты по источникам +
     `analysisReady`) и `POST .../quotes/fetch` (period 1Y/3Y/5Y/MAX или
     from/through; опрос всех включённых провайдеров по priority).

5. **Портфели**
   - Пользовательские create/list/read/replace/soft-delete операции.
   - Доступ всегда ограничен владельцем из авторизованной сессии.
   - Полная замена набора позиций атомарна. Активы должны быть активны и
     уникальны в портфеле; веса точно составляют 100%; положительные
     `quantity`, `purchasePrice`, веса и финансовые десятичные значения
     сохраняются без бинарного float в БД.
   - Удаление мягкое. Ответы портфеля помечаются `Cache-Control: no-store`.

6. **AI-помощник**
   - Провайдеры интерпретации (`AI_PROVIDER`): `deterministic` (default),
     `ollama` (loopback `OLLAMA_BASE_URL`, модель `AI_OLLAMA_MODEL`/`OLLAMA_MODEL`)
     и `openai` — любой OpenAI-совместимый `/chat/completions` API
     (`AI_API_BASE_URL` https, `AI_API_KEY`, `AI_API_MODEL`). При сбое любого
     внешнего провайдера — graceful fallback на детерминированный вывод.
   - Используется для: интерпретации анализа портфеля (summary/risks/
     recommendations с дисклеймером), предложений mapping-полей для источников
     (только с одобрением администратора) и нарратива по статистике активности
     пользователя (`GET /api/activity-events/insights`).
   - Финансовые расчёты модель не выполняет; во внешние API уходят только
     посчитанные метрики/агрегаты, помеченные как недоверенные данные.
   - Windows setup: `npm run setup:ollama`.
   - Не расширять роль AI без отдельного согласования обработки данных,
     качества, затрат и проверки результатов.

7. **Аудит**
   - `AuditService` + порт `AuditEventRepository` + `PrismaAuditEventRepository`
     пишут события в существующую модель `AuditEvent`. Запись никогда не
     прерывает запрос: ошибки аудита логируются и не меняют HTTP-ответ.
   - События фиксируются на уровне роутеров после успешной операции и
     включают `userId` из сессии, IP и User-Agent: `AUTH_REGISTER`,
     `AUTH_LOGIN`, `AUTH_LOGIN_FAILED` (без пароля, только email),
     `AUTH_LOGOUT`, `PORTFOLIO_CREATED/UPDATED/DELETED`,
     `PORTFOLIO_ANALYSIS_COMPLETED`, `ANALYSIS_REPORT_GENERATED` (с форматом),
     `PRIVATE_QUOTE_IMPORT`, `QUOTE_IMPORT`, `CATALOG_*`,
     `MARKET_DATA_SOURCE_CREATED/UPDATED` (только имена изменённых полей),
     `BENCHMARK_RATE_SYNC`.
   - `GET /api/audit-events` — только ADMIN, фильтры `userId`, `action`,
     `entityType`, `from`, `through`, keyset-пагинация `limit`/`cursor`.
     В OpenAPI добавлены путь и схемы `AuditEvent`/`AuditEventPage`.
   - `GET /api/activity-events` — тот же формат для любого авторизованного
     пользователя, но субъект принудительно текущий пользователь сессии
     (actor `userId` ИЛИ `User`-entity, что покрывает `AUTH_REGISTER`);
     параметр `userId` в query игнорируется и не может подсмотреть чужую
     ленту. Это задел под AI-аналитики активности пользователя.
   - Сырые CSV и содержимое документов в `details` не пишутся; для импорта
     фиксируется только счётчик строк.

8. **Счета и платежи (test mode)**
   - Один `Account` на пользователя в одной валюте (`cashBalance`
     Decimal(24,8)); `PaymentCard` хранит только masked PAN + SHA-256 hash
     (полный номер не сохраняется), Luhn-валидация при регистрации.
   - Тестовые карты как у платёжных sandbox: `4242...4242`/`5555...4444`
     approve с симулированным `testBalance`, `4000...0002` всегда decline,
     `4000...009995` decline по недостатку средств; не-тестовые PAN
     отклоняются `LIVE_PAYMENTS_UNSUPPORTED`.
   - `AccountTransaction` (DEPOSIT/WITHDRAWAL/PORTFOLIO_INVEST/
     PORTFOLIO_PAYOUT) + `LedgerEntry` пишутся атомарно в
     `PrismaAccountRepository.applyOperation`; баланс дебетуется через
     `updateMany ... gte` — овердрафт невозможен даже при гонке.
   - `Portfolio.investedAmount` — нетто-номинал, двигается только
     портфельными трансферами; кросс-валютные ноги конвертируются по
     последнему `CurrencyRate` fixing (прямая пара или инверсия), снапшот
     курса (rate/rateDate/source/direction) замораживается в транзакции.
   - `CurrencyRate` — fixings `source=MANUAL` (ручной admin-ввод,
     `POST /api/currency-rates`) и `source=CBR` (ежедневный sync с ЦБ РФ,
     `POST /api/currency-rates/sync`, порт `CurrencyRateProvider` +
     `CbrCurrencyRateProvider` на cbr-xml-daily.ru, SSRF-hardened HTTPS).
   - Эндпоинты: `GET/POST /api/accounts`, `/statement`, `/statement/export`
     (CSV), `/transactions`, `/ledger`, `/cards` (GET/POST/DELETE),
     `/deposits`, `/withdrawals`, `/portfolio-transfers`. Миграции:
     `accounts_payments_fx`, `portfolio_invested_amount`,
     `payment_card_pan_hash`.

9. **Сделки и оценка портфеля**
   - `PortfolioTrade` (BUY/SELL) — журнал сделок: расчёт идёт по
     `investedAmount` портфеля (кэш в валюте портфеля), атомарно через
     `PrismaPortfolioTradeRepository.executeTrade`; BUY обновляет
     quantity + средневзвешенный purchasePrice, SELL уменьшает quantity
     (полная ликвидация запрещена — позиция снимается через PUT).
   - Кросс-валютные сделки конвертируются по CurrencyRate на дату
     исполнения со снапшотом курса; торговля только по активам,
     уже входящим в позиции портфеля.
   - `GET /api/portfolios/{id}/valuation` — рыночная оценка: последняя
     цена (private-котировки приоритетнее shared), cost basis, нереализованный
     P&L, итоги в валюте портфеля; `PortfolioView.investedAmount` теперь
     отдаётся в API.
   - `GET /api/accounts/statement/export` — CSV-выписка (≤5000 строк).
   - Миграция: `portfolio_trades`.

10. **Вовлекающие функции (engagement)**
    - `CorporateAction` (DIVIDEND/SPLIT, admin CRUD) +
      `GET /api/corporate-actions/portfolios/{id}/dividends` — ожидаемые
      выплаты, yield on cost, годовой доход в валюте портфеля.
    - `GET /api/portfolios/{id}/rebalancing` — drift веса к целевой
      аллокации и предлагаемые сделки (из valuation).
    - `Watchlist`/`WatchlistItem` + CRUD `/api/watchlists` — последняя
      цена по каждому инструменту.
    - `Goal` (PORTFOLIO_VALUE / MONTHLY_INCOME) + CRUD `/api/goals` —
      прогресс из valuation / ожидаемых дивидендов.
    - `Notification` + `GET /api/notifications`, `POST /generate`
      (ленивый генератор DIVIDEND_UPCOMING с dedupeKey), read/read-all.
    - `GET /api/portfolios/{id}/benchmark` — доходность vs бенчмарк-ставка
      (spread — приближённое сравнение, см. architecture.md).
    - `GET /api/portfolios/{id}/trades/export` — CSV сделок (≤5000).
    - `PortfolioTrade.realizedProfitLoss` + `GET /api/portfolios/{id}/tax-report`
      (JSON: сделки с реализованным P&L, дивиденды, потоки кэша, итоги)
      и `/tax-report/export` (CSV). Cost basis — средневзвешенный
      purchasePrice; FIFO-лоты не ведутся (осознанное упрощение).
    - Миграции: `engagement_features` (corporate_actions, watchlists,
      watchlist_items, goals, notifications), `trade_realized_pnl`.

## Последний завершённый этап: анализ портфеля

Главные файлы:

- [`PortfolioAnalysisService.ts`](../src/application/portfolio/PortfolioAnalysisService.ts)
- [`PortfolioAnalysisTypes.ts`](../src/application/portfolio/PortfolioAnalysisTypes.ts)
- [`PortfolioAnalysisErrors.ts`](../src/application/portfolio/PortfolioAnalysisErrors.ts)
- [`portfolioRouter.ts`](../src/presentation/portfolioRouter.ts)
- [`openapi.ts`](../src/presentation/openapi.ts)
- [`portfolioAnalysis.integration.test.ts`](../tests/portfolioAnalysis.integration.test.ts)

Endpoint: `POST /api/portfolios/{id}/analysis`.

Пользователь подтвердил первую модель: `fixed_weight_scenario`. В API она
обозначается `fixed_weight_rebalanced_scenario`. Это **сценарий**, который
периодически возвращает портфель к хранимым весам; он не является фактической
доходностью инвестора. В текущей схеме нет журнала сделок. Для достоверной
истории покупок/продаж в будущем нужен отдельный транзакционный журнал с
движением денег и корпоративными событиями; не подменять им выбранную первую
версию без согласования.

Текущие правила:

- В запросе обязательны `from`, `through`; даты включены в диапазон, период
  не более 1830 календарных дней.
- Для совместимости отсутствие `riskFreeRateMode` означает `manual`.
  В ручном режиме обязателен `annualRiskFreeRate` — строка-доля за год
  (`"0.03"` означает 3%), `>-1` и `<=1`, до шести десятичных знаков.
  Его прежнее преобразование в равные 252 периода и результаты сохранены.
- Для автоматического режима явно передавать `"riskFreeRateMode": "benchmark"`
  и не передавать `annualRiskFreeRate`. Валюта базы портфеля определяет
  источник: RUB/RUONIA, USD/SOFR, EUR/€STR. Другие валюты не поддерживаются.
- В benchmark-режиме эффективная фиксация применяется с её даты до следующей
  фиксации. Фактор за период: `1 + ratePercent / 100 * yearFraction`.
  RUONIA использует сумму `1/366` за каждый accrual day в високосном году и
  `1/365` за день в невисокосном году по датам `(T,t]` (методология ЦБ,
  раздел 2.1, формула 1); SOFR/€STR используют ACT/360. Дни выходных/праздников
  остаются в календарном числе дней с carry-forward предыдущей фиксации.
  Фиксация старше семи календарных дней на последнем accrual day, пустая
  история или отсутствующая фиксация прерывают расчёт с 422; fallback к
  ручной ставке не выполняется.
- Sharpe вычитает применённый risk-free return каждого quote-интервала из
  доходности этого интервала; annualization по прежнему `sqrt(252)`.
  Snapshot сохраняет режим и для benchmark полный набор фактически применённых
  фиксаций (дата, ставка, URL источника, `fetchedAt`); HTML/DOCX/PDF включают
  ту же provenance-таблицу. Для ручного режима `annualRiskFreeRate` остаётся
  строкой; для benchmark он `null`, а assumptions находятся в `benchmarkRate`.
- `Analysis.riskFreeRate` nullable после additive миграции
  `20261209030000_nullable_analysis_risk_free_rate`; для benchmark в scalar
  поле записывается `null`. Старые snapshots без `riskFreeRateMode` по-прежнему
  читаются как manual.
- Все активы должны иметь ту же валюту, что и базовая валюта портфеля.
- Применяются сохранённые включённые дневные котировки. В ответе присутствуют
  коды/имена выбранных источников. Произвольные HTTP-запросы к страницам или
  провайдерам во время анализа не выполняются.
- История должна быть строго синхронна: каждый актив обязан иметь котировку на
  каждую дату в объединении дат. Даты не интерполируются и не отбрасываются
  молча. При несовпадении endpoint отвечает 422. Это может отклонять
  портфели с активами разных биржевых календарей; не устранять эту проверку
  без обоснованного правила календарей/устаревших цен.
- Требуется минимум 253 общих даты, то есть 252 доходностных наблюдения.
  Это выбранный продуктовый порог для годовой выборки/эмпирического VaR, а не
  универсальное регуляторное требование.
- Доходность актива за интервал: `close_t / close_(t-1) - 1`.
  Доходность сценария: сумма простых доходностей активов, умноженных на их
  сохранённые веса. Предполагается перебалансировка до этих весов на каждой
  общей дате.
- Доходность периода: произведение `(1 + return)` по наблюдениям минус 1.
  Геометрическая annualized return использует 252 наблюдения в год.
- Волатильность: выборочное стандартное отклонение доходностей, умноженное
  на `sqrt(252)`.
- Sharpe: средняя дифференциальная доходность по quote-интервалам, делённая
  на стандартное отклонение доходностей портфеля и умноженная на `sqrt(252)`.
  Ручная ставка переводится в одинаковые 252 compounding-периода; benchmark
  ставка начисляется по фактическим календарным дням и source basis. Для
  нулевой волатильности возвращается `null`. Annualization предполагает
  отсутствие серийной корреляции.
- VaR 95%: нижняя 5-я процентиль исторических доходностей через nearest-rank
  (`ceil(0.05 * n)`-я доходность после сортировки), выводится как
  неотрицательная доля потенциального убытка за один интервал котировок.
  VaR не является максимальным/худшим возможным убытком.
- HHI: сумма квадратов долей весов, диапазон 0–1. Поле диверсификации —
  `1 - HHI`, простое дополнение, а не отдельная регуляторная метрика.
- **Обновление 2026-12-08:** успешные результаты теперь сохраняются в существующую
  модель `Analysis` с полным `resultSnapshot` JSON и queryable scalar-значениями.
  Новая миграция `20261208014000_analysis_result_snapshot` добавила колонку
  `resultSnapshot`; применена через `npm run db:deploy`, база без reset.
  Ответ POST включает `analysisId` и `createdAt`. Новый
  `GET /api/portfolios/{id}/analyses` отдаёт snapshot-варианты с limit/cursor,
  default 20/max 100, newest-first. Owner check выполняется в
  `PortfolioAnalysisService` через `PortfolioRepository.findOwnedBy` до
  запроса истории; неизвестная/чужая пагинационная точка возвращает 400.
  В базу пишутся только успешно завершённые расчёты; calculation/validation
  failures не создают RUNNING/FAILED рядов, т.к. endpoint синхронный. Эти
  статусы оставлены для возможных будущих фоновых задач.
- **Обновление 2026-12-09:** новые анализы содержат детерминированную русскую
  factual-интерпретацию: числовое summary и четыре методических caveat-а.
  Источник `deterministic`; внешний `AIProvider` не вызывается, список
  рекомендаций пуст — это не финансовые советы. Interpretation сохраняется
  вместе с анализом через relation `Interpretation` в одной nested Prisma
  create; старые записи без interpretation читаются как `null`. Summary
  хранится как MySQL `TEXT` из-за ограничения `VARCHAR(191)`; применена
  миграция `20261209003000_interpretation_summary_text`.
- **HTML-отчёт (2026-12-09):** реализован endpoint
  `POST /api/portfolios/{id}/analyses/{analysisId}/reports/html`. Он проверяет
  владельца portfolio, получает completed analysis только по паре
  `analysisId+portfolioId`, строит HTML исключительно из сохранённого
  snapshot/interpretation и сохраняет HTML string в `Report.contentJson`
  (schemaVersion 1, contentType text/html). Ответ — `text/html`, attachment,
  `X-Report-Id`; имя файла использует только генерируемый report id.
  `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}` повторно
  скачивает архивную версию, повторно проверяя владельца и связь отчёта с
  анализом. Все
  динамические строки экранируются перед вставкой в HTML. Дополнительной
  миграции/пакета не потребовалось. Тест использует script-подобное имя
  источника и подтверждает escaping + report persistence.
- **DOCX-отчёт (2026-12-09):** добавлен `docx@9.16.2`, Node.js runtime
  совместим (>=16); встроенный генератор не требует установленного браузера.
  `POST /api/portfolios/{id}/analyses/{analysisId}/reports/docx` строит
  документ на том же общем report content model, что HTML, и хранит байты в
  `Report.contentJson` как base64 с версией/Content-Type; формат связывается с
  существующим `ReportFormat.DOCX`. Повторная owner-scoped загрузка:
  `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/docx`.
  При чтении проверяются формат JSON и каноничность base64. Тест подтверждает
  ZIP/DOCX сигнатуру, формат/содержимое в БД и byte-for-byte повторную загрузку.
  Миграция не потребовалась.
- **PDF-отчёт (2026-12-09):** добавлен `pdfmake@0.3.16` (требуется Node.js
  `>=20.19.0`, требование записано в `package.json`). Генератор использует
  bundled Roboto TTF (включает кириллицу), без браузера/Chromium.
  `POST /api/portfolios/{id}/analyses/{analysisId}/reports/pdf` и
  `GET /api/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/pdf`
  используют общий report content model, хранят PDF bytes как base64 в
  `Report.contentJson` и ограничивают доступ к внешним URL/локальным файлам
  (разрешены только пути четырёх встроенных файлов шрифта). Тест проверяет
  `%PDF-`, встроенный шрифт и Unicode map, сохранение/повторную выдачу байтов.
  Схема БД не менялась.

Методические источники и оговорки зафиксированы в `docs/architecture.md`:

- Sharpe, *The Sharpe Ratio*:
  https://web.stanford.edu/~wfsharpe/art/sr/sr.htm
- U.S. DOJ, *Herfindahl-Hirschman Index*:
  https://www.justice.gov/atr/herfindahl-hirschman-index
- Investopedia, *Value at Risk*:
  https://www.investopedia.com/terms/v/var.asp

Это источники методик, не источники живых рыночных значений. При дальнейшем
изменении расчётов повторно проверять первоисточники и явно документировать
продуктовые допущения отдельно от универсальных финансовых определений.

## Benchmark-rate import, storage and Sharpe integration

Import, storage and portfolio analysis integration are complete. Manual mode
remains backward-compatible; benchmark mode is explicit.

- Supported mapping: RUB → RUONIA, USD → SOFR, EUR → €STR.
- Admin endpoints:
  - `GET /api/market-data/benchmark-rates/{currencyCode}?from=YYYY-MM-DD&through=YYYY-MM-DD`
  - `POST /api/market-data/benchmark-rates/{currencyCode}/sync` with the same
    inclusive range in the JSON body.
- Both require ADMIN; POST also follows normal CSRF protection. Dates must not
  be in the future and the inclusive range cannot exceed 1,830 days.
- The dedicated Prisma model stores currency, source code, effective date,
  annualized percentage, fixed official source URL and `fetchedAt`; it does not
  store a source publication timestamp. Observations upsert by source/date.
- The source adapters use fixed official hosts and the existing public-IP DNS
  guard; they limit request duration/response size and reject redirects.
  RUONIA is parsed from HTML, SOFR from JSON and €STR from CSV.
- A live smoke test initially saw a transient ECB 503, but a repeat run of the
  actual adapters succeeded for all sources (5 observations each). This is
  operational source availability, not evidence to weaken host or DNS checks.
- Main implementation files:
  - `src/application/benchmarkRates/BenchmarkRateService.ts`
  - `src/infrastructure/benchmarkRates/HttpsOfficialBenchmarkRateProvider.ts`
  - `src/infrastructure/benchmarkRates/PrismaBenchmarkRateRepository.ts`
  - `src/presentation/benchmarkRateRouter.ts`
  - `tests/benchmarkRateProvider.test.ts`
  - `tests/benchmarkRates.integration.test.ts`
- Migration `20261209020000_benchmark_rate_observations` is applied. Do not run
  `migrate reset`; an older migration checksum discrepancy was previously
  observed and is unrelated to the applied benchmark migration.
- Benchmark fixing provenance is part of the immutable `resultSnapshot`, and
  all three report formats render it from that saved snapshot without fetching
  new source data.
- Focused tests cover ACT/360 weekend and holiday accrual, RUONIA leap-year
  transitions, seven-day freshness, stale/missing history, benchmark-mode Sharpe,
  persistence and report generation. The previous manual analysis contract is
  also covered.
- The official Bank of Russia index methodology PDF confirms the leap-year
  fraction used for RUONIA. New snapshots label this `ACT/ACT (365/366)`;
  readers retain support for legacy numeric basis values in existing snapshots.

## Private quote CSV fallback

- Migration `20261209040000_private_historical_quotes` creates
  `PrivateHistoricalQuote`, keyed by owner, asset and trading date, and is
  applied. It is separate from the shared `Quote` table.
- Endpoints are `POST /api/assets/{assetId}/private-quotes/preview` and
  `POST /api/assets/{assetId}/private-quotes/import`. Authenticated requests
  send the CSV text directly as `Content-Type: text/csv; charset=utf-8`; max
  request size is 1 MB. Columns must be exactly
  `tradeDate,openPrice,closePrice,highPrice,lowPrice,volume`; maximum 500 rows.
- Preview is non-persistent and returns validation errors and up to ten sample
  rows. Import validates the whole CSV and then atomically upserts all rows for
  the current user. Duplicate dates inside a CSV are rejected. Raw CSV files
  are not stored; repeated imports update only that user's rows.
- Analysis queries private quotes only after confirming portfolio ownership.
  At each asset/date shared enabled market quotes take priority and private
  rows fill gaps. This keeps private uploads from overriding public prices or
  affecting another user's scenario. `USER_UPLOAD` is recorded as a quote
  source only when uploaded rows are actually selected.
- CSV parser tests cover BOM/quoted cells, headers, malformed quoting,
  duplicate dates, OHLC validation and atomic rejection. Integration coverage
  verifies preview/import, shared-first behavior, shared-row preservation and
  isolation between users.

## AI-провайдер интерпретаций анализа (2026-12-09)

Задумка пользователя: AI-помощник объясняет результаты расчётов и даёт
рекомендации; тот же AI помогает администратору настраивать источники
(уже реализовано через mapping-suggestions); AI анализирует статистику
действий пользователя (история уже пишется в `AuditEvent`).

Реализовано:

- `AI_PROVIDER=ollama` подключает `OllamaAIProvider`
  (`src/infrastructure/ai/OllamaAIProvider.ts`) к
  `PortfolioAnalysisService`: в модель уходят только посчитанные метрики
  (JSON, помечены как недоверенные данные), ответ валидируется Zod-схемой
  `{summary, risks, recommendations}`, loopback-only URL, лимит 128 КБ,
  таймаут 90 с, `format` JSON-schema + `think:false`, temperature 0.2.
- Успешный ответ сохраняется в `Interpretation` с `source: "external"`;
  в `recommendations` всегда добавляется дисклеймер «не индивидуальная
  инвестиционная рекомендация». Любой сбой провайдера → fallback на
  детерминированную интерпретацию (`source: "deterministic"`, пустые
  recommendations) — анализ не падает из-за AI.
- Фабрика `createAIProvider()` выбирает провайдер по env; при
  `AI_PROVIDER=deterministic` сервис использует встроенный factual-текст
  (более богатый, чем у `DeterministicAIProvider`).
- Тест `tests/aiInterpretation.integration.test.ts` проверяет external-
  интерпретацию с дисклеймером и fallback при исключении провайдера.
- `GET /api/activity-events` + `subjectUserId` в `AuditEventQuery`
  (actor ИЛИ User-entity) — пользовательская лента активности для будущей
  AI-аналитики. Тест `tests/activityEvents.integration.test.ts`.
- Попутный фикс: `authRouter` login теперь явно делает `session.save()`
  до ответа — express-session сбрасывает заголовки до завершения записи в
  store, и первый запрос после логина мог попасть в гонку и получить 401.

- `GET /api/activity-events/insights` — `UserActivityInsightsService`
  агрегирует портфели/позиции, завершённые анализы (средние метрики
  последних анализов по каждому портфелю), события аудита по типам и
  first/last activity (окно ≤1000 событий, флаг `truncated`). Нарратив —
  через новый метод порта `AIProvider.explainActivity`: Ollama
  (product-analytics промпт) при `AI_PROVIDER=ollama`, иначе
  детерминированный factual-текст; дисклеймер обязателен, сбой провайдера
  → fallback. Тест `tests/activityInsights.integration.test.ts`.

Не сделано (сознательно): персональные рекомендации по портфелю от AI
(интерпретация — описательная, не советует сделки); прочие AI-провайдеры
кроме Ollama — порт позволяет добавить адаптер.

## Что осталось сделать

Подробный чек-лист находится в [`TODO.md`](./TODO.md). Текущий список:

1. **Качество/API.** Flat-конфигурация ESLint 9 уже добавлена; осталось
   проверить все endpoint-ы OpenAPI, выполнить требование задания по минимуму
   20% coverage, если оно подтверждено исходным документом, и поддерживать lint
   без ошибок. Не добавлять coverage tooling, пока не проверены имеющиеся
   зависимости/скрипты.
2. **Архитектурные материалы проекта.** C4, UML, обоснование модели/3NF,
   архитектурные решения и результаты качества.
3. **Клиент.** Отложен до стабилизации backend/API.

Будущие изменения расчётов должны сохранять модель как явно обозначенный
сценарий, пока пользователь отдельно не согласует журнал реальных транзакций.
Особо проверить поведение по акциям с разными торговыми календарями, дивидендам,
сплитам, комиссии/денежным потокам и source freshness — эти случаи пока не
моделируются в метриках.

## Стиль реализации и проверки

- Следовать существующему направлению зависимостей: Router → application
  service → порт → Prisma repository. Не импортировать Prisma в application
  service.
- Валидацию HTTP-входа выполнять существующим Zod-паттерном в router;
  доменные/application ошибки явно преобразовывать в стабильные HTTP-ответы.
- Финансовую точность на границе API/БД сохранять decimal strings и Prisma
  Decimal. Float допустим только внутри статистических вычислений, с явной
  проверкой конечности и контролируемым округлением результата.
- Тестировать реально требуемое поведение интеграционно на MySQL. Не заменять
  исходный запрос на проверку близкой, но иной метрики.
- Не делать разрушительные действия с БД и не использовать reset-команды.
  Перед миграцией изучить существующие данные, схему и `migrate status`.
- После этапа обновлять архитектуру только при изменении архитектурного
  поведения, `changes.md` — при каждой коррекции кода, TODO — при изменении
  статуса/очереди.

Последняя успешная проверка после commercial-grade hardening:
`npm test` — 51/51; `npm run build` — успешно; `npm run lint` — успешно;
`npx prisma migrate status` — 12 миграций применены, схема актуальна
(включая `20261209164918_idempotency_records`; старый failed-record
`20261206203800_market_data_sources` удалён из `_prisma_migrations`,
drift устранён без сброса данных).
Покрытие измерено встроенным `node --experimental-test-coverage`: ~94% строк
по всем файлам `src` — требование 20% из задания выполнено с запасом.
OpenAPI документирует все 34 маршрута под `/api/v1` (проверено
сопоставлением с роутерами); `npm run openapi:export` пишет `openapi.json`.

Что добавлено на этом этапе (см. `changes.md` от 2026-12-09):
- `/api/v1` — каноническая версия API, `/api` — deprecated alias;
- `X-Request-Id` + structured JSON logging (`LOG_LEVEL`) + httpLogger;
- `/api/health/live` и `/api/health/ready` (readiness через `SELECT 1`);
- `loadServerEnv` — Zod-валидация env при старте;
- единый error contract `{error:{code,message,details?},requestId}`
  через `sendApiError` — при добавлении роутов использовать только его;
- `Idempotency-Key` на analysis и обоих импортах котировок
  (`IdempotencyRecord`, `PrismaIdempotencyStore`, `respondIdempotent`).

`eslint.config.mjs` использует `@eslint/js` и `typescript-eslint`; lint сканирует
`src`, `tests`, `scripts` и `prisma`. `no-undef` отключён только для TypeScript,
так как проверку имён обеспечивает TypeScript, а не core ESLint. Неиспользуемые
аргументы, начинающиеся с `_`, разрешены для обязательных параметров
middleware/stub-функций.

Последний `npm install` сообщил о четырёх high severity advisories. Автоматический
`npm audit fix --force` не запускался; аудит и потенциально breaking обновления
оставлены отдельной задачей.

## Рекомендуемый старт следующего агента

1. Прочитать этот документ, [`TODO.md`](./TODO.md), `architecture.md` и конец
   `changes.md`.
2. Перед изменениями проверить `git status` и не перезаписывать чужие
   незакоммиченные файлы. Повторный запуск полного набора тестов не нужен без
   изменения кода; перед новым связным этапом сверить миграционный статус.
3. Backend-функционал и коммерческий hardening ядра завершены. Оставшиеся
   backend-пункты — только backlog в `architecture.md` (rate-limit store,
   worker split, OpenTelemetry, API keys, GDPR deletion, data export) и
   архитектурные deliverables для отчёта. Клиент остаётся отложенным.
