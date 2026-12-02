# ADR-030: Watchlist Price Alerts

## Status
**Implemented** - 2026-11. **Partly superseded** - 2026-12 by
[ADR-035](035-watchlist-drop-alerts.md): target prices and deviation
thresholds (points 1–3) are replaced by alerts on price drops; delivery,
permission, hidden polling and bundle (points 4–7) still hold.

## Context

The watchlist (`favoritesStore`) already had per-item deal thresholds, but they
were passive: they highlight rows and fill the deals badge only while the user
looks at the trade list. Players asked to be told when a watched item is
offered at or below a price they choose ("Elytra ≤ 12 Diamond"), also while the
tab is in the background, and only once per offer.

Constraints: the app is static and account-free; the shops Worker is on the
Workers Free plan (100k requests/day for the account, 10 ms CPU per request),
and since the refactor polling pauses while the page is hidden. The initial
bundle is close to its size budget (ADR-021).

## Decision

1. **Target price per favourite, opt-in alert flag.** `FavoriteItem` gains
   optional `targetPrice: { amount, currency }` (per 1 unit of the watched
   item, the currency in base units: a valuation name in lower case) and
   `alert: boolean`. `alert` is off by default, so existing thresholds stay
   silent until the user turns the bell on; setting a new target price in the
   watchlist turns it on, and clearing both the target and the threshold turns
   it off. Same storage key; old entries load unchanged. Entries are read with
   `z.looseObject`, so keys of a newer version survive a load and save by an
   older one. Loading validates **entry by entry**, so one invalid entry no
   longer wipes the watchlist. The store does not validate `update()`: the
   watchlist validates what the user types (also text the browser cannot read
   as a number).
2. **Client-side check after every data change.** The data loader's `search`
   dep runs after the first load and after each refresh that brought a changed
   payload; `main.ts` also checks the alerts there. The watchlist (whose code
   is prefetched after the first load anyway) checks then and on every
   watchlist change. Matching (`src/favorites/price-alerts.ts`, pure): a trade
   of a watched item with alerts on and a target or threshold, in stock (admin
   shops always are), whose price per unit of the watched item (a Diamond
   block or a box of them is priced per block; the cost counts in base units,
   so 1 Diamond block paid is 9 Diamond) in the target currency is ≤ the
   target, or whose same-currency deviation (never an "≈" estimate, ADR-019)
   is ≤ the threshold.
3. **Dedupe and re-arm.** An alert key is `tradeKey|reason` (the trade key
   includes the lot sizes, so a price change is a new offer). A key alerts once
   while it keeps matching. A key that stops matching is forgotten after
   `ALERTS.REARM_MS` (6 h): an offer that disappears and comes back later alerts
   again, sold-out/restock flapping does not. Keys that matched at the last
   check stay quiet after a long gap without checks (tab closed overnight). At
   most `ALERTS.MAX_SEEN` (500) keys are kept in `STORAGE_KEYS.ALERTS_SEEN`.
4. **Delivery.** Always a toast (`tone: 'alert'`, `role="alert"`) with a
   **Show** action: one match searches for the item (through the URL sync, as
   Back/Forward would), several open the watchlist. While the tab is hidden the
   toast stays until dismissed and, if the user turned notifications on, a
   system notification is shown: through the app's service worker registration
   when there is one (required on Android; `data.url` is the search URL), else
   `new Notification()`. If that throws a TypeError (Android without a service
   worker), notifications count as unsupported for the rest of the visit: the
   watchlist stops offering them and hidden refreshing stops. A click on the
   notification makes the PWA's service worker focus a window and post
   `{ type: 'open-search', url }`; the alerts code applies that URL like
   **Show** (only for pages of this app). One tag, so a newer notification
   replaces the previous one. Texts are capped at `ALERTS.MAX_TEXT_CHARS`; names
   from the public feed are plain text everywhere.
5. **Permission only on request.** `Notification.requestPermission()` is only
   called from the "Enable notifications" button in the watchlist, never on
   load. The preference is `STORAGE_KEYS.ALERT_NOTIFY`. A denied permission
   shows "blocked in browser settings"; toasts keep working.
6. **Slow polling while hidden, opt-in.** Only while an item has alerts on and
   notifications are on, the shops poller refreshes every
   `ALERTS.HIDDEN_REFRESH_MS` (5 min) while hidden
   (`setHiddenIntervalMs`); otherwise refreshing pauses while hidden as before.
   That is at most 288 requests per hidden tab-day instead of 1,440.
7. **Bundle.** Only the check call, the schema fields, the store's `update()`
   and per-entry loading are in the initial bundle. The matching, the notifier
   (`alert-notifier` chunk, loaded once an item has alerts on) and the UI are
   on demand (ADR-021). The notifier uses the toast view directly, not
   `showToast()`, which would otherwise become live code in the initial chunk.

## Web Push considered and deferred

Alerts while no tab is open need Web Push: a VAPID key pair (private key as a
Worker secret), a `PushSubscription` per browser stored server-side (D1), each
user's watchlist and targets stored server-side, a sender that evaluates the
targets after each data snapshot and sends encrypted payloads (RFC 8291
aes128gcm with WebCrypto), subscription expiry and clean-up, and on iOS an
installed PWA. Deferred because:

- **Privacy:** it turns a static, account-free app into one that stores
  per-user data, with deletion requests and a write path on a public endpoint.
- **Cost:** evaluating every subscriber's targets against ~7k trades does not
  fit the Free plan's 10 ms CPU per request or cron run; it would have to live
  in the price history snapshot job (ADR-029), which runs hourly at best.
- **Value:** the user base is small, and most players have the site open
  while they are online.

Revisit once the history snapshots are stable: that job is the natural sender,
and its per-pair medians would enable "below the 7-day median" alerts.

## Consequences

- Alerts arrive only while a tab is open (in the background with
  notifications on, at most ~5 min late, more where browsers throttle hidden
  tabs).
- Each tab checks independently; they share the seen keys through
  localStorage, so a second tab usually stays quiet, but two tabs refreshing at
  the same moment can both alert.
- When storage is full or unavailable, alerts may repeat.
- `FavoriteTargetPriceSchema` does not cap the currency length: `maxLength`
  would add zod code to the initial bundle, and the value is written by the app
  itself from a list of currencies.
