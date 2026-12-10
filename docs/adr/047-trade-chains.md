# ADR-047: Trade Chains

## Status
**Implemented** - 2026-12. A second tab of the Flips dialog (ADR-044).

## Context

A flip is two trades: buy an item at one shop and sell it to another for more
of the same currency. Players asked for longer runs: start with what they
have, then buy, sell, buy again, and end up richer. Measured on the live data
(7,056 trades, December 2026):

- There are 149 flips, but also 19 / 73 / 99 profitable loops of 3 / 4 / 5
  trades. 149 of the 156 loops of 3 or more trades go through two or more
  currencies (emerald → raw copper block → diamond → emerald) or a barter shop,
  which no flip can find.
- Only 171 items are accepted as payment anywhere, so the graph of trades is
  small: about 2,000 (item paid, item received) pairs.
- Trying every chain is exponential: 4 trades take 0.1 s, 6 trades 1.3 s,
  and 20 would never finish.
- Valuing the end at the mid rate invents profit: one chain ends with 3,420
  gold ingots "worth" 3.3 emeralds each, while the shop in the same chain pays
  0.25.

## Decision

1. **A Chains tab in the Flips dialog** (`dialogs/chains-panel.ts`): the
   dialog's header holds two tabs, Round trips (the flips) and Chains, which
   slide and swipe like the cart's and the help's (ADR-036). A chain card
   reads like a flip card: the gain and "+ Cart" first, then numbered steps,
   give → get at a shop, the trade's uses in its tooltip. The player says what they have ("I have 64
   Emerald"); the search starts at once from 64 emeralds when the tab opens.
   Start items are what some trade accepts as payment and has a value,
   currencies first (`getChainStartItems()`), plus the block of each
   currency (Diamond block, Emerald block, …): trades are priced in base
   units, so a block start is searched as its base (5 Diamond block = 45
   Diamond).
2. **A chain runs from that holding to a currency**, at most 20 trades
   (`valuation/chains.ts`, pure). Each trade is used a whole number of times,
   within its stock, and at most once per chain; what a trade does not spend
   is left over. Hidden shops (ADR-042), full chests and trades out of stock
   (ADR-038) are left out, as for flips. Selling straight back to the shop or
   owner just bought from is not a step (a flip with oneself).
3. **Profit is what can be cashed in.** A currency counts at its sell rate in
   emeralds, what shops pay for it (`graph.quote(currency, 'Emerald').sell`).
   Emerald is always worth 1. A currency without a sell rate (gold and iron
   today) is not where a chain ends. Leftover currencies and leftover start
   items count; other leftovers are listed but count as lost. Profit = end +
   kept leftovers − start, in emeralds.
   **Each trade has to earn its trip.** Ranked by profit alone, the longest
   chain allowed always won, because every extra trade that gains anything
   adds to it (×109 in 20 trades, the last dozen adding little). Chains rank
   by their end value discounted by 5% per trade (`tradeCost`): a longer
   chain only beats its own start when its extra trades multiply the value
   by more than 1.05 each. On the live data the best chains are now 5 to 13
   trades (×73 in 10 trades scores above ×109 in 20). The search stops once
   the best chain has not changed for 4 trades (it rarely does afterwards:
   the same top chains with or without the stop), so it usually ends after
   about 14 of the 20 trades, and the status says how long the chains are.
4. **Shown in diamonds and as a multiple.** Players count in diamonds, and
   emerald amounts run into thousands, so a card shows the profit in
   diamonds at the diamond's market value ("≈ 43 Diamond profit", in
   emeralds when diamonds have no value) and how many times the start the
   end is worth ("×109"). Every trade that ends in a currency shows that
   multiple so far, as a small badge after the step's trade (the trade's
   uses are in its tooltip). A percentage was rejected: the best chains gain thousands
   of percent (`formatInDiamonds()`, `formatMultiplier()`,
   `valuation/rate-presentation.ts`).
5. **Beam search, one trade per step.** After each trade the search keeps,
   per item held, the 6 richest ways to hold it (a state as rich as one kept
   is a twin shop of the same owner and is dropped). Value lookups are cached
   per search because a currency quote walks the currency graph. 20 trades
   take about 0.5 s on the live data, at most ~50 ms per step.
6. **Shown as found, with a progress bar.** `searchChains()` is a generator
   that yields after each trade; the panel renders the progress and the best
   chains so far, then waits for a frame. A new search, or closing the dialog,
   stops the old one at its next step. It runs on the page, in the lazy
   exchange rates and flips chunk; there is no worker.
7. **No variants.** A chain is left out when it starts with all the trades of
   a better one (or the better one starts with all of its trades), or when
   half its trades are in a better one. Trades are compared by owner, amounts
   and items, so twin shops count as the same trade. At most 30 chains.
8. **"+ Cart"** puts every trade in the cart with its number of uses, as a
   flip does, and fixes their order in the route (below). The cheaper cart
   leaves the trades of a chain or flip alone: each one's item pays the next,
   so none is a purchase to make cheaper (`getPurchaseLines()`, ADR-041).
9. **A cart can carry a route order.** A cart item may have a `step`, its
   place in the route order, saved with the cart. Adding a chain or a flip
   (buy before sell) appends its trades after those already ordered
   (`cart/route-order.ts`, lazy, through `cartStore.replaceAll()`, which
   keeps steps). `computeRoute()` visits those items first, in step order,
   and sorts the rest by distance from the last of them (`orderCartItems()`,
   `cart/cart-order.ts`), so live navigation, the nav map and route copying
   follow the chain. A removed item loses its place (also when added again);
   a cheaper-cart swap (of a purchase, never of a chain's trade) leaves the
   other items' places as they were;
   "Shortest route" on the Route tab drops the order. The store gained no
   code: the initial bundle had 40 bytes left (ADR-021).

## Alternatives

| Option | Why not |
|--------|---------|
| Only closed loops (start item = end item) | Asked for "start from what I have, end richer"; loops are a subset |
| Exhaustive search to 4–5 trades | Misses the long chains; 6+ is too slow |
| Bellman-Ford for positive cycles | Finds one cycle per run, ignores stock and whole trades |
| Value the end at the mid rate | Profit that cannot be cashed in (the gold example above) |
| Rank by profit alone | The longest chain allowed always wins, however little its last trades add |
| Run it in the shop data worker | Needs the start from the page, and 0.5 s in steps is fine on the page |
| Reuse leftover currency later in the chain | Many more states for a gain the player can make by hand |

## Consequences

- Chains are long: the best ones on the live data have 5 to 13 trades and
  cover tens of thousands of blocks. Each trade relies on the data being current; a
  shop that sold out or changed its price breaks the rest of the chain.
- 5% per trade is a judgement: 10% favours 4 to 8 trades, 0 to 3% brings back
  chains of about 20. It is not a setting yet.
- The route visits a chain's stops in its order, which is usually longer than
  the shortest route; "Shortest route" trades that for distance. Share links
  and imports carry items only, not the route order.
- The beam keeps only a few ways to hold each item, so a better chain can be
  missed; a wider beam finds slightly more (12: +2% profit) at twice the time.
- Leftover currency is banked, not spent later, so the listed gain is a lower
  bound.
