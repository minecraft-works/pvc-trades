# ADR-044: Flip Alert

## Status
**Implemented** - 2026-12. Builds on the flip finder (ADR-019) and the watchlist
alerts' delivery (ADR-030, ADR-035). Written for the Flips tab of the
exchange rates dialog; since Flips became a dialog of its own (header button),
the option sits at the top of the Flips dialog and every alert opens it.
Amended 2026-12: the flip cards tell each flip as one trip with totals in
one unit (decision 7), and the alert names a flip the same way.

## Context

The Flips list shows profitable buy-here, sell-there round trips, but only when
it is opened. A good flip is a race: another player buys the stock, or the
shop owner changes the price. Players asked for a notification when a flip
turns up, without watching the list. A notification per flip would be noise:
there are tens to hundreds of flips and every refresh (60 s) moves some of
them. Only the best few are worth a trip.

Constraints:

- The initial bundle was 41.7 of 42 kB (brotli): at most a few bytes of the
  feature may live in it (ADR-021).
- Finding flips costs the valuation (`restoreValuation()`), so it must stay
  out of the initial bundle too.
- A hidden tab is only refreshed when alerts with system notifications are on
  (ADR-030), once per 5 minutes.

## Decision

1. **An option in the Flips dialog, off by default.** "Alert me when the top 3
   changes" (`dialogs/flip-alert-bar.ts`), kept in `STORAGE_KEYS.FLIP_ALERTS`
   (`stores/flip-alert-store.ts`; plain functions, so only the read is in the
   initial bundle). Turning it on offers the same "Enable notifications" button
   as the watchlist; the permission and the switch are shared with the price
   alerts (`ALERT_NOTIFY`).
2. **What alerts: a flip enters or leaves the top 3** (`ALERTS.FLIP_TOP_COUNT`,
   the first three cards of the list). Flips that only swap places inside the
   top 3, and anything below it, stay quiet. The text lists both sides:
   "Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"
   (`favorites/flip-alerts.ts`, pure).
3. **A flip is its two shops and what they swap** (`getFlipKey()`: coordinates,
   world, result and cost of both trades, whichever way round), not its price
   or stock. A flip that gets more or less profitable is the same flip; a
   flip whose shop changes the price so far that it stops being profitable,
   sells out or is hidden (ADR-042) has left.
4. **No alert for the first look.** The best flips are recorded in memory when
   the alert is turned on and at the first check after a load, and only later
   changes alert. The check waits for fresh data (`dataLoader.whenFresh()`):
   the service worker's stored copy can be hours old, and its flips would all
   look gone or new. It also waits for the hidden shops (ADR-042) and never
   runs without price tables or trades. The baseline is not saved: a visit
   starts quiet.
5. **Delivery as the price alerts, and now for both:** a toast with "Show"
   (opens the Flips dialog), a short two-beep sound, and, when system
   notifications are on, a system notification whether or not the tab is in
   front (`favorites/alert-delivery.ts`, shared with the price alerts, which
   used to notify only while hidden). The sound is made with Web Audio
   (`favorites/alert-sound.ts`), so there is no file to download, and the
   notification asks for the system's own sound (`silent: false`,
   `renotify: true`, so a notification that replaces the previous one
   sounds too). The notification is tagged `pvc-flip-alert` (so it does not
   replace a price alert). Its click
   URL is the app with `?flips=1`; the service worker's `open-search` message
   is told apart from a search by `isFlipsAlertUrl()`, which also keeps the
   price alert listener from resetting the search.
6. **Loaded on demand.** `app/flip-alert-notifier.ts` is its own chunk, loaded
   by the Flips dialog (to turn the alert on or off) and, only while
   the alert is on, by the watchlist chunk's alert check
   (`favorites-dialog.ts`). That chunk is prefetched after the first data load
   and its check already runs after every changed refresh, so the initial
   bundle only gained about 100 bytes (41.82 kB). The hidden-tab refresh is
   shared (`favorites/hidden-refresh.ts`): it runs while price alerts or the
   flip alert are on.
7. **A flip card is one trip, in totals of one unit**
   (`valuation/flip-story.ts`, pure: `describeFlip()`; drawn by
   `dialogs/flips-panel.ts`). The cards used to show each shop's lot and a
   multiplier ("BUY 1,728 for 7 Diamond block ×1 / SELL 16 for 1 Diamond
   ×108"): the player had to multiply, and convert Diamond into Diamond
   block, to see what they gain. Now a card reads: the item (with its
   seller-given name and enchantments) and the profit ("+5 Diamond block",
   with a muted "+71%"), then two numbered steps, "Buy 1,728 Emerald block
   at ORES … − 7 Diamond block" and "Sell them at Money Talks … + 12
   Diamond block", then the distance (and any leftover the sell trade's
   whole lots cannot take) and "+ Cart". Rules:
   - Quantities are what one trip moves (the trade uses `findFlips` chose,
     within stock), in the unit each shop trades. "Sell them" when the sell
     shop takes exactly what was bought, else "Sell 4 Iron ingot".
   - All money on a card is in one unit: the currency's block (block
     conversions, reversible ones only) when the money paid, the money
     received and the profit are all whole numbers of blocks, else the base
     item ("− 48 Diamond … + 66 Diamond", never 5⅓ Diamond block). The
     conversion is exact: amounts are counted in base units and only shown
     in blocks when they divide evenly.
   - A flip paid in one currency and paid out in another (the finder only
     pairs one currency today, so this is defensive) shows each side in its
     own currency, the profit as "≈ +…" and a muted line whose tooltip says
     why.
   - The shop's own lot and how often it is used ("108 × 16 Emerald block
     for 1 Diamond") is the total's tooltip. Shop names stay text links to
     the shop on the map.
   - The alert names a flip as its card heads it: item and profit
     (`formatFlipProfit(describeFlip(flip))`), so both use the same unit.
   On a narrow card (a phone) each total goes under its step (a container
   query), so the step text keeps its width.

## Alternatives

| Option | Why not |
|--------|---------|
| Alert on every new flip | Dozens a day; the user would turn it off |
| Alert on a minimum profit | Needs a number the user does not know, the problem ADR-035 removed for price alerts |
| Identify a flip by its full trade keys | A repriced flip would count as one that left and one that entered |
| Save the top 3 across visits | Alerts on changes that happened while away, mostly stale; two tabs would both alert |
| A check of its own in the initial bundle | Over the 42 kB budget |
| Cards with each shop's lot and a ×uses multiplier | The player multiplies and converts units in their head to see the gain |
| Money always in blocks from 64 base units (the rates' rule, `presentAmount`) | Fractions of blocks ("5.3 Diamond block") next to whole base amounts on one card |

## Consequences

- The sound needs the page to have been touched once since it loaded (browser
  autoplay rules); turning the alert on counts. It cannot be switched off
  separately: turn the alert off, or the system's notification sound off.
- The alert only works while a tab of the page is open, like the price alerts.
  A hidden tab checks every 5 minutes, and only with system notifications on.
- Hiding a shop that makes a top-3 flip alerts "Gone" at the next refresh.
- `findFlips` runs on the page after every changed refresh while the alert is
  on (the Flips dialog runs it once per opening).
