# ADR-038: Shops with a Full Chest

## Status
**Implemented** - 2026-12

## Context

A shop's chest holds what it sells and the payments it receives. When it is
full, the game refuses the trade: "Trade aborted: This shop does not have
enough storage space." The feed has no free-space field, so such a shop
looks like any other. Its offer can't be bought, yet it counted as a deal,
in the medians, the price graph (ADR-037), the flips, the watchlist alerts
and the price history.

The case that showed it: Trader's exchange at 83 69 −3477 sells 1 Diamond
for 11 Emerald blocks (−45%) and buys one for 10. Paying refused the trade.
Its stocks did not move between 2026-11-28 and 2026-12-05, which fits a shop
nobody could trade with.

## Decision

### 1. Deduce a full chest from the stock

A trade's `stock` is how often the shop can still hand out its item, so
stock × amount is the least the container holds of that item.
`getMinimumSlots()` (`src/chest-space.ts`) counts the fewest slots those
items take: each distinct item once (type, name, enchantments and lore), at
its largest stock × amount across the shop's trades (several trades of one
item draw on one pile), divided by its stack size (1, 16 or 64).

`isChestFull()` is true when that fills the largest container a shop can
use, a double chest of 54 slots (`CHEST_SLOTS`, kept in `chest-space.ts` with the stack sizes so the initial bundle does not carry it). There is then no slot for the
payment. Admin shops are never full: their stock is a placeholder (ADR-024).

Trader holds at least 1582 diamonds (25 slots) and 184 × 10 emerald blocks
(29 slots): 54.

### 2. Show it, leave it out of the numbers

The pipeline (`processShopPayload()`) marks every trade of such a shop
`chestFull`. `isTradable()` (in stock and not full) decides what counts:

| Part | Full chest |
|------|------------|
| Search results | Listed. The whole row is struck through in the muted text colour (the ★ and + still work), the stock number in the sold-out colour; its tooltip starts with "Chest full". A word did not work: "Full" read as fully stocked, and "Chest full" wraps in the phone column |
| Deal % | Still shown, judged against the other shops, but without colour; the tooltip starts with "Chest full: …" |
| Valuation: pair prices, item values, rates, price graph, yardsticks | Left out (`buildValuation()`) |
| Deals filter | Left out |
| Best per item | Loses to any offer that can be bought |
| Watchlist drop alerts (ADR-030, ADR-035) | Left out |
| Flips | Left out |
| Price history: median, min (`summarizeMarket()`) | Left out |

No `HISTORY_MODEL_VERSION` bump and no Worker change: leaving a full shop
out moves a pair's median exactly as its going out of stock would, which the
history already records. The check runs in the shop data worker and the
snapshot job; the page only reads the flag, so the initial bundle only gains
the cell text.

### 3. Room for only a few payments (nearly full chests)

A chest short of 54 slots can still run out of room halfway through a
shop's stock. `getUsesThatFit()` plays a recipe's uses one after the other:
what the shop sells shrinks, what it is paid grows, and the items must fit
54 slots at every use (checked where a pile needs another slot, so it is
cheap). The last stack of a pile counts with its spare room; the freed room of
what was sold counts too. The pipeline then:

- gives no room even for the first payment: the trade is `chestFull`, as in §2;
- gives room for fewer uses than the stock: the trade's `stock` (and
  `displayStock`) is **capped** there and `roomLimit` records the cap, so
  flips, chains, bargains, bulk plans, alerts and the stock-weighted prices
  all see the quantity that can really be traded. The stock cell's tooltip
  says so. The trade is not struck through.

Larryy's exchange (83 69 −3477, 2026-12-22 to 2027-01): 1591 diamonds (25
slots) and 178 × 10 blocks (28 slots): 53 slots. The free slot and the last
stack's 12 spare take 76 blocks: 6 of the 1591 diamond trades, not a
flip's +282 diamonds.

The counts stay lower bounds, so the cap can still be too high, never too low.

### 4. Evidence (data of 2026-12-05, 1186 player shops)

- No player shop's items fill more than 54 slots, so the bound is never above
  the largest container. 8 shops fill exactly 54, with 28 trades in stock.
- Two of those trades were Deals: PlayerA's 27 Totems of undying for 3
  Emerald blocks (54 shulker boxes, −89%) and .player2's 64 Sweet berries
  for 1 Emerald (54 stacks, −97%).
- Flips: 168 → 139. 29 went through a full chest, among them buying
  Trader's 99-emerald diamond to sell it elsewhere.
- History: 8 of 595 pairs get another median, 5 another minimum.
- The Emerald–Diamond rate does not move (144 sell, 180 buy).

## What the data cannot show

- **Payments a shop does not sell back.** A shop selling only logs for
  diamonds keeps the diamonds out of the feed, so a chest can be full of
  payments without the feed showing it. 19 more shops reach 52 or 53 slots
  and may well be full; they are not marked. The check finds full chests; it
  cannot prove a chest has room.
- **The exact count in a partial stack.** Stock 184 of 10 emerald blocks
  means 1840 to 1849 blocks, so the last stack has room for 7 to 16. Whether
  one payment still fits is unknown; marking the whole shop is the simpler,
  explainable rule, and at most a trade or two could still go through.
- **Container size.** A single chest or barrel (27 slots) can be full well
  below 54; the feed doesn't say which container a shop uses.
- **Stack sizes** come from a short list (`getMaxStackSize()`). An
  unstackable item the list misses counts as 64 per slot, which can only
  miss a full chest, never invent one.

## Consequences

- A visible bargain that refuses to trade no longer pulls medians, rates,
  flips and alerts, and is no longer offered as a deal or as the best offer.
- Players still see the shop and why it is not counted.
- A shop owner who empties the chest is counted again at the next refresh.
- Possibly later: mark 27-slot fulls if the feed ever names the container,
  or let players report "chest full" from the trade details.
