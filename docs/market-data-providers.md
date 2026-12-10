# Бесплатные API рыночных данных для провайдеров

Приложение **не привязано** к конкретному источнику: администратор регистрирует
провайдера через `POST /api/market-data/sources` (endpoint template + mapping
profile) и включает его. Этот документ — каталог бесплатных API, которые можно
подключить без изменения кода.

## Как приложение потребляет провайдера

Три пути загрузки котировок:

| Путь | Эндпоинт / механизм | Что нужно провайдеру |
|---|---|---|
| Котировки по требованию | `POST /api/market-data/assets/{id}/quotes/fetch` | `endpointTemplate` + `mappingProfile.historicalQuoteMapping`, `isEnabled` |
| Исторический импорт | `POST /api/market-data/sources/{id}/historical-quotes/import` | то же |
| Realtime-поллинг | `MarketDataPollingWorker` (в `main.ts`) | `mappingProfile` с `recordPath/observedAtPath/lastPricePath` (+ опц. `bidPricePath/askPricePath`) |
| Ручная загрузка | `POST /api/market-data/assets/{id}/quotes/import`, private CSV `/api/assets/{id}/private-quotes/*` | не нужен провайдер — источник `ADMIN_IMPORT` |

### Контракт провайдера

```jsonc
{
  "code": "MOEX_ISS",                     // ^[A-Za-z][A-Za-z0-9_]{1,63}$
  "name": "MOEX ISS",
  "endpointTemplate": "https://host/path/{ticker}?from={from}&till={through}",
  "authType": "NONE",                     // NONE | BEARER_TOKEN_ENV | API_KEY_HEADER_ENV
  "credentialEnvKey": "PROVIDER_API_KEY", // имя ENV-переменной с секретом (не сам ключ!)
  "credentialHeaderName": "X-API-Key",    // для API_KEY_HEADER_ENV
  "priority": 100,                        // меньше = приоритетнее
  "pollIntervalSeconds": 60,              // >= 10, для realtime-опроса
  "isEnabled": true,
  "mappingProfile": { /* см. ниже */ }
}
```

- Плейсхолдеры в `endpointTemplate`: `{ticker}`, `{from}`, `{through}` (ISO-даты).
- `mappingProfile` — JSON-path маппинг ответа: массивы сегментов
  (`["candles","data"]`, индексы массивов — числа). Пути полей:
  `recordPath`, `observedAtPath`, `lastPricePath`, опц. `bidPricePath`,
  `askPricePath`, и `historicalQuoteMapping`:
  `tradeDatePath, openPricePath, closePricePath, highPricePath, lowPricePath, volumePath`.
- **Подсказка маппинга**: `POST /api/market-data/sources/{id}/mapping-suggestions`
  с телом `{"sample": <реальный JSON-ответ API>}` возвращает предлагаемый профиль —
  используйте его, чтобы не угадывать пути.
- Ограничения транспорта: только публичный HTTPS (SSRF-фильтр), таймаут и лимит
  размера ответа; секреты только через ENV (`credentialEnvKey`), в БД не хранятся.

## Каталог бесплатных API

### Акции / ETF

| Провайдер | Покрытие | Формат | Auth | Лимиты | Шаблон endpoint (пример) |
|---|---|---|---|---|---|
| **MOEX ISS** | MOEX: акции, облигации, фонды (RUB) | JSON | нет | мягкие, без ключа | `https://iss.moex.com/iss/engines/stock/markets/shares/securities/{ticker}/candles.json?interval=24&from={from}&till={through}` |
| **Yahoo Finance** (неофициальный) | Глобальные акции/ETF | JSON | нет (cookie `crumb` иногда нужен) | неофициально, без гарантий | `https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?period1=...&period2=...` — даты в UNIX-времени, наш шаблон подставляет ISO → может потребоваться обход |
| **Stooq** | Глобальные акции (CSV daily) | CSV | нет | бесплатный | `https://stooq.com/q/d/l/?s={ticker}.us&i=d` — CSV, не JSON → только через ручной импорт |
| **Alpha Vantage** | Глобальные | JSON/CSV | API key (бесплатно ~25 запр/день, 5/мин) | demo-ключ `demo` | `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol={ticker}&apikey=$KEY` |
| **Finnhub** | Глобальные + US real-time free tier | JSON | API key | free: 60 выз/мин | `https://finnhub.io/api/v1/stock/candle?symbol={ticker}&resolution=D&from={from}&to={through}&token=$KEY` |
| **Twelve Data** | Глобальные | JSON | API key | free: 8 кредитов/мин, 800/день | `https://api.twelvedata.com/time_series?symbol={ticker}&interval=1day&start_date={from}&end_date={through}&apikey=$KEY` |
| **Tiingo** | Глобальные EOD | JSON | API key | free: 500 символов/час, 20k/день | `https://api.tiingo.com/tiingo/daily/{ticker}/prices?startDate={from}&endDate={through}` + header `Authorization: Token $KEY` |
| **marketstack** | Глобальные EOD | JSON | API key | free: 100 выз/мес | `https://api.marketstack.com/v1/eod?access_key=$KEY&symbols={ticker}` |
| **Polygon.io** | US акции (free: 15-мин задержка) | JSON | API key | free tier | `https://api.polygon.io/v2/aggs/ticker/{ticker}/range/1/day/{from}/{through}?apiKey=$KEY` |
| **Tinkoff Invest API** | MOEX/T-Invest инструменты | JSON (gRPC/REST) | Bearer token | тариф брокера | REST sandbox/production — сложнее, нужен маппинг под их figi/lot-модель |
| **Nasdaq Data Link** (ex-Quandl) | Наборы данных (WIKI и др.) | JSON/CSV | API key (demo `/demo`) | free datasets | `https://data.nasdaq.com/api/v3/datasets/...` |

### Валюты (уже частично есть)

| Источник | Что даёт | Примечание |
|---|---|---|
| **CBR** `cbr-xml-daily.ru/daily_json.js` | Официальные курсы ЦБ → RUB | уже интегрирован: `POST /api/currency-rates/sync` |
| **Frankfurter** `api.frankfurter.dev/v1/` | Курсы ECB, ~30 валют, без ключа | JSON, можно завести как MARKET_DATA-провайдер или расширить currency-rates |
| **exchangerate.host / open.er-api.com** | ~160 валют, без ключа | free tier с дневным лимитом |

### Криптовалюты (если появятся активы)

| Провайдер | Покрытие | Auth | Примечание |
|---|---|---|---|
| **Binance public API** | crypto spot | нет | `https://api.binance.com/api/v3/klines?symbol={ticker}USDT&interval=1d&startTime=...` — symbol без разделителя, даты в ms |
| **CoinGecko** | crypto + часть акций-токенов | demo key опц. | щедрый free tier |
| **CoinPaprika** | crypto | нет | бесплатный, без ключа |

## Рекомендация для курсовой

**MOEX ISS** — лучший первый выбор: бесплатный, без ключа, официальный,
отдаёт именно российский рынок (акции, облигации, фонды), JSON, HTTPS.
Свечи `interval=24` дают готовые OHLCV за день — идеально ложатся на нашу
модель `Quote`.

Примерная конфигурация (поля маппинга проверить через
`mapping-suggestions` на реальном ответе — структура `candles.data` это
массивы, а не объекты):

```jsonc
POST /api/market-data/sources
{
  "code": "MOEX_ISS",
  "name": "MOEX ISS candles",
  "endpointTemplate": "https://iss.moex.com/iss/engines/stock/markets/shares/securities/{ticker}/candles.json?interval=24&from={from}&till={through}",
  "authType": "NONE",
  "priority": 100,
  "pollIntervalSeconds": 3600,
  "isEnabled": true,
  "mappingProfile": {
    "version": 1,
    "recordPath": ["candles", "data"],
    "observedAtPath": [6],              // колонка 'begin' (datetime)
    "lastPricePath": [1],               // колонка 'close'
    "historicalQuoteMapping": {
      "tradeDatePath": [6],             // 'begin' → дата дневной свечи
      "openPricePath": [0],             // 'open'
      "closePricePath": [1],            // 'close'
      "highPricePath": [2],             // 'high'
      "lowPricePath": [3],              // 'low'
      "volumePath": [5]                 // 'volume'
    }
  }
}
```

> Порядок колонок в `candles.json` по документации ISS:
> `open, close, high, low, value, volume, begin, end` — индексы выше
> соответствуют ему, но **обязательно проверьте на реальном ответе** через
> `mapping-suggestions`, прежде чем включать провайдер.

## Практические замечания

- **Неофициальные API** (Yahoo, Stooq-скрейпинг) могут меняться без предупреждения
  и нарушать ToS — для курсовой допустимо, для «взрослого» прода лучше
  официальные (MOEX ISS, Alpha Vantage, Finnhub, Twelve Data).
- `endpointTemplate` обязан содержать `{ticker}`; неизвестные плейсхолдеры
  `{}` в шаблоне запрещены валидатором.
- Realtime-поллинг опрашивает **все enabled-провайдеры с валидным
  realtime-маппингом** по `pollIntervalSeconds` — для исторических источников
  (MOEX candles, Stooq) realtime-маппинг можно не заполнять, тогда воркер их
  пропустит (`isRealtimeQuoteMappingProfile` отсеет).
- Для CSV-источников (Stooq и т.п.) универсальный JSON-провайдер не подойдёт —
  используйте `quotes/import` или private-quotes CSV pipeline.
