# ADR-035: Watchlist Price Drop Alerts

## Status
**Implemented** - 2026-12. Replaces the target prices and deviation thresholds
of [ADR-030](030-watchlist-alerts.md) (points 1–3); its delivery, notification
permission, hidden polling and bundle decisions (points 4–7) still hold.

## Context

ADR-030 alerted when a watched item was offered at or below a target price the
user typed per item ("Elytra ≤ 12 Diamond", in a chosen currency) or at or
below a deviation threshold (≤−25 % … ≤−100 %), and only once the user turned
the item's bell on. That asked a lot: the user had to know a fair price in each
currency (Diamond, Emerald, Bank-O'-Notes, …), keep it up to date as prices
move, and switch alerts on. The threshold also drove a row highlight and the
watchlist badge (the number of trades meeting a threshold), so a watchlist
without thresholds showed no badge at all.

Price history is now recorded (ADR-029), and the app already tracks the price
of every offer, so "tell me when it gets cheaper" no longer needs a number from
the user.

## Decision

1. **The watchlist is a list of items.** No target price, no threshold. Each
   item has a bell; alerts are **on unless turned off** (`FavoriteItem.alert
   !== false`), so an item added to the watchlist alerts without any setting.
   Saved entries of earlier versions load unchanged: their `maxDeviation` and
   `targetPrice` keys are kept (the schema is loose) but unused. An explicit
   `alert: false` stays off; entries without `alert` alert from now on.
   ADR-030 stored `alert` only when the user set a target or toggled the bell,
   so most entries have none and start alerting.
2. **What a drop is: the cheapest offer got cheaper.** After every data change
   (ADR-030 §2), per watched item and currency, the cheapest in-stock offer's
   price per unit (`price-alerts.ts`, same per-unit and base-unit rules as
   ADR-030) is compared with that pair's **reference price**: the lowest
   cheapest price seen. An offer at least `ALERTS.MIN_DROP_PCT` (5 %) below the
   reference alerts and becomes the new reference. Smaller dips keep the
   reference, so several small steps add up to an alert.
3. **No repeats, no flapping.** A dearer cheapest offer (the cheap one sold
   out) replaces the reference only after `ALERTS.REBASE_MS` (24 h) without an
   offer at that price, so a sell-out and restock stays quiet. The first price
   seen for a pair (a new item, or the first check after this change) only sets
   the reference. A pair without offers is forgotten after 24 h. A drop that
   happened while no tab was open alerts at the next check.
4. **State.** The reference prices live in `STORAGE_KEYS.ALERT_PRICES`
   (`alertPriceStore`, `{ v: 1, checkedAt, prices: [[pairKey, price, seenAt]] }`),
   shared by all tabs. ADR-030's announced keys (`shop-trades-alerts-seen`)
   are deleted on load (`OBSOLETE_STORAGE_KEYS`).
5. **Text.** "🔔 Elytra dropped 15% from 13 to 11 Diamond at Sky Shop"; the
   system notification's title is "Elytra dropped 15%", its body "From 13 to 11
   Diamond at Sky Shop". Several drops in one check: "🔔 3 watchlist price
   drops". **Show** works as in ADR-030.
6. **UI.** The watchlist rows show the item name and the bell; editing renames
   the item (its bell setting moves with it). The bar under the list explains
   the rule ("drops by 5% or more") and offers notifications as before. The
   watchlist badge counts the watched items; the "deal alert" row highlight is
   gone with the thresholds.
7. **One click to watch.** With nothing left to set per item, a trade row's ★
   watches its item, or stops watching it, at once instead of opening the
   dialog. The dialog opens from a ⭐ button next to the exchange rates and cart
   buttons, which carries the badge; the ☆ in the Buying field, which opened the
   dialog for the typed search, is removed (type the name in the dialog's add
   row instead).

## Alternatives considered

- **Market median from the server history** (`/trends`, ADR-029): alert when
  a pair's median fell over the last hour. Rejected: it updates hourly, needs
  the history Worker, and one new cheap shop barely moves a median, while that
  shop is exactly what a buyer wants to hear about. `/trends` also sends only
  percentages, not the prices for "from … to …".
- **Keep the target price as an option next to the drop alerts.** Rejected for
  a simpler watchlist; the drop alert covers the common case of waiting for a
  better price.

## Consequences

- Watching an item is enough to get alerts; nothing to configure.
- Existing watchlists start alerting on drops (they were silent unless a target
  or threshold was set and the bell turned on). Thresholds and target prices
  set before are no longer used.
- An item sold in several currencies alerts per currency.
- Alerts still arrive only while a tab is open (ADR-030 "Web Push considered
  and deferred").
- When storage is full or unavailable, drops may be missed or repeated.
