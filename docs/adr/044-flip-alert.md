# ADR-044: Flip Alert

## Status
**Implemented** - 2026-12. Builds on the flip finder (ADR-019) and the watchlist
alerts' delivery (ADR-030, ADR-035). Written for the Flips tab of the
exchange rates dialog; since Flips became a dialog of its own (header button),
the option sits at the top of the Flips dialog and every alert opens it.
Amended 2026-12: the flip cards tell each flip as one trip with totals in
one unit (decision 7), and the alert names a flip the same way. Amended
again 2026-12: the same deal at several pairs of places is one card, and one
flip of the top 3 (decision 8; decision 3 now names shops by name and owner).
Amended 2026-12 (compact cards): the option is a bell in the dialog's header,
the card has no item title row (step 1 names the item), and no explanatory
lines (decisions 1 and 7). Amended by [ADR-059](059-bargains-and-opportunities.md): the Flips dialog is now **Opportunities**; the flips are its Round trips tab, which a flip notification opens.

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

1. **A bell in the Flips dialog's header, off by default**
   (`dialogs/flip-alert-toggle.ts`), before the ✕ and as large (44px on a
   touch screen): an outline bell while off, filled in the accent while on,
   `aria-pressed`, named "Alert me when the top 3 flips change". Its tooltip
   tells how alerts arrive while on ("Alerts on — system notification with
   sound", "Alerts on — in this page only (notifications blocked)"). Kept in
   `STORAGE_KEYS.FLIP_ALERTS` (`stores/flip-alert-store.ts`; plain
   functions, so only the read is in the initial bundle). Turning it on
   confirms with a toast that says how alerts will arrive; while system
   notifications are off, the toast's "Enable notifications" button asks
   for the permission (a click, as the browser requires). The permission
   and the switch are shared with the price alerts (`ALERT_NOTIFY`). It
   used to be an outlined "🔔 Alert me when the top 3 changes" button at
   the top of the body, with a line of explanation under it and an "Enable
   notifications" button: the product owner asked to move it and drop the
   text, which pushed the flips down on every opening.
2. **What alerts: a flip enters or leaves the top 3** (`ALERTS.FLIP_TOP_COUNT`,
   the first three cards of the list, counted as groups: decision 8). Flips that only swap places inside the
   top 3, and anything below it, stay quiet. The text lists both sides:
   "Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"
   (`favorites/flip-alerts.ts`, pure).
3. **A flip is its two shops and what they swap** (`getFlipIdentity()` in
   `valuation/flip-groups.ts`: each shop's name and owner, with what it
   gives, whichever way round; a shop with neither is its coordinates), not
   its price, stock or place. A flip that gets more or less profitable is the
   same flip, and so is the same deal at another pair of same-named shops; a
   flip whose shop changes the price so far that it stops being profitable,
   sells out or is hidden (ADR-042) has left. (It used to be the two shops'
   coordinates, so the same deal at three pairs of places was three flips
   of the top 3, and one pair selling out alerted.)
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
   block,    to see what they gain. Now a card reads: the profit ("+5 Diamond block",
   with a muted "+71%" and any "×3") and "+ Cart" on its first line, then
   two numbered steps that read **give → get**, left to right in the order
   the trip happens: "8 Diamond block → 1,728 Emerald block “Nestor's
   Emeralds” at Spring Cleaning" and "1,728 Emerald block → 12 Diamond
   block at Money Talks", then a muted line with the distance (and any
   leftover the sell trade's whole lots cannot take). (They used to read
   "Buy 1,728 Emerald block at Spring Cleaning … − 8 Diamond block" and
   "Sell them at Money Talks … + 12 Diamond block": what you get came
   first and what you gave sat in a money column on the right, so a step
   was read right to left.) Step 1 names the item
   as the table does: its name, the name the seller gave it and the
   enchantment badge. The card used to start with the item as a title
   ("Emerald block “Nestor's Emeralds”") beside the profit, which step 1
   repeated, and the list with a line explaining the cards ("Each card is
   one trip: …"); both went, as the steps say it. "+ Cart" moved from a
   footer row (beside the distance) to the profit's line: a whole row less
   per card, and the distance, now alone, stays one short muted line, also
   on a phone. (The distance on the first line with "+ Cart" in a row of
   its own was tried: a row taller per card, and the distance wrapped under
   the profit on a phone.) Rules:
   - Each step is a trade line (`trade-line.ts`, AGENTS.md): what you hand
     over, "→", what you get, the get side in bold and the give side muted,
     so the eye lands on the result; then "at Shop", muted, on the same
     line when it fits, else wrapped under the step whole. There is no
     money column any more: the amounts are in the flow, and the profit,
     the only total worth comparing between cards, heads the card. A
     right-aligned total would repeat a number the line already says.
   - Quantities are what one trip moves (the trade uses `findFlips` chose,
     within stock), in the unit each shop trades. Step 2 gives what the
     sell shop takes ("4 Iron ingot → 2 Emerald" when 5 were bought: the
     leftover is named in the muted line).
   - All money on a card is in one unit: the currency's block (block
     conversions, reversible ones only) when the money paid, the money
     received and the profit are all whole numbers of blocks, else the base
     item ("48 Diamond → … → 66 Diamond", never 5⅓ Diamond block). The
     conversion is exact: amounts are counted in base units and only shown
     in blocks when they divide evenly.
   - A flip paid in one currency and paid out in another (the finder only
     pairs one currency today, so this is defensive) shows each side in its
     own currency, the profit as "≈ +…" and a muted line whose tooltip says
     why.
   - The shop's own lot and how often it is used ("16 Emerald block → 1
     Diamond, 108 times") is the step's tooltip. Shop names stay text links
     to the shop on the map.
   - The alert names a flip by its item and profit
     (`formatFlipProfit(describeFlip(flip))`), so both use the same unit;
     the card has no title, so the alert keeps the item name its step 1
     gives.
   On a desktop the dialog is 640px wide (ADR-036, content-driven width),
   so a step and its shop share one line; on a phone the shop wraps under
   the step.
8. **The same deal at several pairs of places is one card**
   (`valuation/flip-groups.ts`, pure: `groupFlips()`). One owner often runs
   several shops of the same name ("Wood", "Sell Wood"), so the list showed
   cards that read word for word alike: in the live data (December 2026)
   139 flips made 110 different cards, 17 of them shown two to four times. Flips are grouped
   when their cards read alike: same item (valuation identity), same buy
   shop and same sell shop (name and owner), same quantities, totals, profit
   and leftover; only the places differ, so they are interchangeable trips,
   each with its own stock. Rules:
   - Groups keep the ranking: a group comes where its best flip came. Hidden
     shops are left out before grouping (`findFlips`), and the list's 50
     cards are 50 groups.
   - The card tells the nearest pair (shortest distance): its story, its
     shop links (the map opens that shop), "6.0k blocks apart · nearest of
     3" and "+ Cart", which adds that one trip ("Adds the nearest pair").
     A muted "×3" chip next to the profit says how many pairs there are
     (tooltip "3 shop pairs with the same deal"). No list of the other
     pairs: once the nearest is done or sold out, the next refresh shows the
     next one.
   - Different profits (a shop with less stock makes a smaller trip) or
     owners never merge: those cards read differently.
   - The flip alert's top 3 are the first three groups with different
     identities (decision 3), so pairs of a group selling out, or the same
     shops with a trip of another size, never alert on their own.

## Alternatives

| Option | Why not |
|--------|---------|
| Alert on every new flip | Dozens a day; the user would turn it off |
| Alert on a minimum profit | Needs a number the user does not know, the problem ADR-035 removed for price alerts |
| Identify a flip by its full trade keys | A repriced flip would count as one that left and one that entered |
| Identify a flip by its shops' coordinates | The same deal at three pairs of same-named shops filled the top 3, and one pair selling out alerted |
| Identify a flip group by its card (with the totals) | Totals follow the stock, so every sale would alert |
| One card per pair of places | Cards that read word for word alike; the player cannot tell which to pick |
| A group card listing every pair | Long cards for no gain: the pairs are interchangeable, the nearest is the one to take |
| Save the top 3 across visits | Alerts on changes that happened while away, mostly stale; two tabs would both alert |
| A check of its own in the initial bundle | Over the 42 kB budget |
| Cards with each shop's lot and a ×uses multiplier | The player multiplies and converts units in their head to see the gain |
| Money always in blocks from 64 base units (the rates' rule, `presentAmount`) | Fractions of blocks ("5.3 Diamond block") next to whole base amounts on one card |
| The alert switch as a labelled button at the top of the list, with a line of explanation | Pushed the flips down on every opening for an option set once; the bell in the header takes no room |
| An item title row on each card | Step 1 already names the item; a row less per card |

## Consequences

- The sound needs the page to have been touched once since it loaded (browser
  autoplay rules); turning the alert on counts. It cannot be switched off
  separately: turn the alert off, or the system's notification sound off.
- The alert only works while a tab of the page is open, like the price alerts.
  A hidden tab checks every 5 minutes, and only with system notifications on.
- Hiding a shop that makes a top-3 flip alerts "Gone" at the next refresh.
- `findFlips` runs on the page after every changed refresh while the alert is
  on (the Flips dialog runs it once per opening).
