# ADR-045: Identical Trades in One Shop

## Status
**Implemented** - 2026-12

## Context

A shop sometimes lists the exact same trade more than once. xNightyy's shop
"enchant" lists "1 Elytra [Mending 1, Unbreaking 3] for 7 Diamond block"
twice (stock 2 and 1). The table showed two identical rows, the shop map pill
listed it twice, adding one to the cart marked both (they share one trade
key), and the medians and price history counted the offer twice.

The data of 2026-12-07 (1219 shops, 7180 trades) has 129 groups of trades
that are the same in everything the feed tells (result, payment items and
their names, enchantments, lore and amounts), 434 listings more than needed.
Most of them are not the same item in game: the feed leaves out what sets
their variants apart.

| Result or payment the feed can't tell apart | Groups | What the feed leaves out |
|---|---|---|
| `ENCHANTED_BOOK` without enchantments | 19 | Stored enchantments |
| `WRITTEN_BOOK` (also as payment, e.g. quest books) | 19 | Title and pages |
| `AXOLOTL_BUCKET`, `TROPICAL_FISH_BUCKET` | 11 | Variant |
| `POTION`, `SPLASH_POTION`, `TIPPED_ARROW` (`LINGERING_POTION`) | 14 | Effect |
| `FILLED_MAP` (map art) | 5 | Map id |
| Bundles (`BUNDLE`, `*_BUNDLE`) | 9 | Contents |
| Banners (`*_BANNER`; `SHIELD`) | 8 | Patterns |
| Leather armour (`LEATHER_*`), `WOLF_ARMOR` | 5 | Dye colour |
| `GOAT_HORN` | 3 | Instrument |
| `OMINOUS_BOTTLE`, `SUSPICIOUS_STEW` | 3 | Level, effect |
| `FIREWORK_ROCKET` (`FIREWORK_STAR`), `DECORATED_POT`, `PLAYER_HEAD` | 3 | Flight time, sherds, skin |
| Shulker boxes of any of these, or of named stacks | 9 | Their contents' data |
| **Fully described: merged** | **21** | |

Types in brackets had no duplicates in the data but leave out the same
data as their neighbours. A group with several such items counts once, under
the first of them (the result before the payment). A shulker box's lore lists each stack by type
(`- 64x QUARTZ_BLOCK`) or, when named, by name only (`- 1x Terminal 1_0`):
a named stack's type and any stack's enchantments are unknown, so a box is
fully described only when every stack in it is a fully described type and
not an enchanted book.

## Decision

Option A of the product owner: merge trades only when they are identical
and every item in them (result and payment) is fully described by the feed.

- **Where:** in the shop data pipeline (`processShopPayload()`, ADR-032),
  per shop, before the trades are made: `mergeIdenticalRecipes()` in
  `src/identical-trades.ts` (pure). Every consumer sees one trade: the
  table, maps, cart, navigation, valuation, Deal %, flips, alerts, bulk
  planner, new trades and the hourly history snapshot (which runs the same
  pipeline).
- **Identity:** type, name, amount, enchantments (in any order) and lore of
  the result and both payment items. A difference in anything visible is a
  different trade and stays.
- **Stock:** identical trades hand out one pile (as `getMinimumSlots()`
  already assumes, ADR-038), so the merged trade has the highest of their
  stocks, never the sum. The trade kept is the one with the highest stock,
  the first listed of those, at the place of the first listing; everything
  else keeps the feed's order.
- **Not merged:** trades of different shops, and trades with an item the
  feed cannot tell apart. These keep one row each; there is no "N kinds"
  view.
- **Admin shops** merge the same way; their stock stays a placeholder for
  unlimited (ADR-024).
- **Full chests** are judged per shop from the piles, so merging changes
  nothing there.
- **Cost:** a rough key (item types and amounts) finds the candidates in one
  pass; only those get the full identity. About 5 ms for 7180 trades in Node,
  next to some 250 ms for the whole pipeline.

### Price history: no `HISTORY_MODEL_VERSION` bump

The trade keys do not change (identical trades already shared a key), so the
new trades (ADR-034) are unaffected. The base-unit and valuation model does
not change either: an offer simply stops being counted twice, as when a shop
removes a listing, which the history already records. On the data of
2026-12-07, 4 of 593 pairs get another median and 6 another row (offers),
among them a shulker of quartz blocks listed 7 times by one shop. A bump
would restart every pair's history for that.

## Consequences

- 39 fewer rows (7180 → 7141): 21 groups become one trade each.
- The cart, route and map no longer show the same trade twice.
- Medians, flips and alerts count each pile once.
- Listings the feed cannot tell apart still share a trade key, so adding
  one of them to the cart still marks the others; telling them apart needs
  data the feed does not have.
- Durability and armour trims are not in the feed either. Shops sell such
  gear new and untrimmed as a rule, so they do not keep trades apart.
