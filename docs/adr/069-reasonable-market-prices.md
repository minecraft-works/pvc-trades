# ADR-069: Stock-Weighted & History-Smoothed Reasonable Market Prices

## Status
**Implemented** - 2026-12. Amends [ADR-019](019-exchange-rate-model.md) (currency graph edge rates) and [ADR-037](037-price-index.md) (market reference prices).

## Context

In a posted-price chest-shop economy, the unweighted median of all in-stock listings is systematically biased away from the going rate players actually pay:

1. **Survivor bias:** Overpriced asks never sell out, so they sit in stock indefinitely and drag the Buying median up (e.g. Playtime certificate showed **28** Diamond blocks when multiple stocked shops asked **16–22** db). Conversely, lowball bids never run out of payment and drag the Selling median down (Playtime certificate showed **8** db when stocked buyers paid **12–14** db).
2. **Duplicate listings per owner:** `countIndependentShops()` deduplicates by owner/cluster for the trust check, but `median()` counted every listing equally.
3. **Stockout volatility:** A single player buying out the cheapest stocked shop should not immediately reset what the market considers a reasonable price; price expectations adjust gradually over weeks, not hours.

## Decision

One unified market price model (`src/valuation/market-price.ts`) applied everywhere — Exchange Rates, Deal %, Item Values (`getTrustedItemValue`), Price Graph / yardsticks, Item Price History (`summarizeMarket` / `price_point`), Bargains (`findBargains`), Bulk planner, Trade chains, and `shop-deals` for the game mod. The old unweighted `median()` function has been removed from `src/valuation/statistics.ts` so no valuation path can fall back to it:

### 1. Per-snapshot stock-weighted competitive price (`reasonablePrice`)

- `TradeInput` and `PriceEntry` carry `stock` (available units of `resultItem` in base units: `displayStock × resultAmount`, or `Infinity` for admin shops).
- For every `(result, cost)` pair, compute the **stock-weighted interpolated lower quantile** (`q = 0.20`) with a **per-owner weight cap** (`25 %` of total weight in multi-owner markets; infinite admin stock is capped to the market's largest finite stock and subject to the same 25 % owner cap).
- Because every market is keyed by `(result, cost)`, the same formula is symmetric: Buying `A` with `B` reads `reasonablePrice(a|b)` (competitive low ask, `q = 0.20`), and Selling `A` for `B` reads `1 / reasonablePrice(b|a)` (competitive high bid; for emerald-valued `sellPrices` in `getTrustedItemValue`, the symmetric upper quantile `q = 0.80`).
- `findBargains()` compares the cheapest offer against `reasonablePrice()` of the other owners' in-stock offers, so overpriced low-stock listings cannot manufacture false bargains.

### 2. 30-day smoothing via hourly EMA (`market_prices`) & unified item price history

- `summarizeMarket()` (`src/valuation/market-summary.ts`) also records `reasonablePrice()` into `price_point`, and `HISTORY_MODEL_VERSION` (along with `MODEL_VERSION` in `workers/history/snapshot-answer.ts`) is bumped to `2` so pre-ADR-069 unweighted-median history is excluded from `/history` and `/trends` rather than creating an artificial drop on the charts. The next hourly snapshot writes a clean keyframe under model `2`.
- A new 1-row D1 table `market_prices(id = 1, ts, body, state)` (`workers/history/migrations/0020_market_prices.sql`) stores the hourly exponential moving average in log-price space with a **14-day half-life** (`τ ≈ 20.2 days`, `α = 1 − exp(−Δt / τ)`). Absent pairs keep their last smoothed price and drop out after **30 days** unseen.
- Updating takes **1 D1 read + 1 D1 write per hour** in `scripts/history-snapshot.ts` (`scripts/history/market-prices.ts`). `scripts/history-snapshot.ts` also passes the smoothed prices into `buildValuation()` for `shop-deals`.
- `workers/history` serves `body` as is on `GET /market-prices` (`workers/history/market-prices.ts`, same 1-row read + isolate/edge cache pattern as `GET /shop-deals` in ADR-046).

### 3. Browser integration and graceful fallback

- `src/data-loader/market-prices-fetch.ts` fetches `GET /market-prices` in parallel with shop data (best-effort, 4 s timeout).
- `buildValuation(trades, settings, historyPrices)` blends each pair's live `reasonablePrice` with its historical smoothed price in log space (`5 %` live weight, `95 %` history). When `historyUrl` is unset, offline, or for a brand-new pair, it falls back seamlessly to the live `reasonablePrice`.

### 4. Currency-graph rate history (`rate_point` & `GET /rate-history`)

- Because many currency pairs in the Exchange Rates dialog have no direct trades (they are composed through the `CurrencyGraph`, e.g. Playtime certificate → Diamond → Emerald), `scripts/history-snapshot.ts` (`scripts/history/rate-history.ts`) also records the hourly Buy/Sell quotes of every connected `(from, to)` currency pair from the same unified `CurrencyGraph` into `rate_point(from_currency, to_currency, ts, buy, sell)` (`workers/history/migrations/0021_rate_history.sql`), writing only pairs that moved > 0.5 % (~5–20 rows/hour).
- `workers/history` serves `GET /rate-history?from=<base>&to=<base>&days=<7|30|90|365>` (`workers/history/routes/rate-history.ts`), edge-cached per snapshot.
- In the Exchange Rates dialog (`src/dialogs/rates-panel.ts`), each non-trivial currency row gets an inline chart toggle that lazily loads `src/dialogs/rate-history-view.ts` (via `src/history/rate-history-client.ts`) and renders the interactive 30-day sparkline scaled to the active side (Buying/Selling), amount, and block unit.

## Consequences

- **Positive:** Exchange Rates and Deal % reflect the stocked going rate (e.g. Playtime cert ~16.1 / 12 db instead of 28 / 8 db) and resist single-shop buyout spikes. One price definition powers every feature. Existing `/history` charts stay intact.
- **Negative:** One additional lightweight cached request (`GET /market-prices`, ~15–20 KB gzipped) on load, and one extra 1-row table in `pvc-history` D1.
