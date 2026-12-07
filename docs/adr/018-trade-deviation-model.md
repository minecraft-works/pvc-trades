# ADR-018: Trade Deviation Model (Item Identity and Same-Currency Comparison)

## Status
**Implemented** - 2026-11. Extends [ADR-001](001-price-aggregation-design.md). Amended by [ADR-019](019-exchange-rate-model.md): blocks count as their base in the same-currency comparison, only in-stock trades count, and the emerald fallback is shown as an estimate. Amended by [ADR-037](037-price-index.md): the same-currency median is nudged towards a price graph when a market has few shops, and an item's clearly cheaper market in another currency becomes the yardstick (decision 3). Amended 2026-12: renamed items are priced as their type with their name (decision 1).

## Context

The **Deal** column (deviation) is the default sort and the main reason to use the app. A review of live data (6,748 trades, 4,702 in stock) found that most of the column was misleading:

| Symptom | Share of judged trades | Cause |
|---------|------------------------|-------|
| `0%` | 35% | A single listing set the "market price" for any non-core item, so it was compared with itself |
| `≥ +300%` | 18% | Variants shared one price (plain vs enchanted gear, all enchanted books, all potions); diamond-priced goods were compared with emerald-priced goods |
| `≤ −90%` | first 104 rows of the default view | Filled shulker boxes used as payment were valued as empty boxes |

Two facts about the data shape the design:

1. **Variants are often missing from the data.** Potions have no effect, written books no content, and enchanted books have an empty `enchant` (stored enchantments are not exported). Enchanted gear *does* carry `enchant`.
2. **The server runs two inconsistent currencies.** Direct trades put 1 Diamond at ~144 emeralds (16 emerald blocks), but goods priced in diamonds imply a much lower rate. Of 482 remaining `≥ +300%` trades, 258 were paid in diamonds.

## Decisions

### 1. Item identity (`src/valuation/item-identity.ts`)

- Enchanted items get their own price key: `Diamond pickaxe [efficiency 5, unbreaking 3]` (sorted, normalized).
- **Renamed items** (amended 2026-12) are priced as their type with the seller's name, `Dirt “Diamond”` (`getItemName()`), on both the cost and the result side. A shop takes only that exact renamed stack, so a dirt named "Diamond" must never count as a diamond: before, the name alone was the key, which let anyone skew the Diamond medians, exchange rates and flips with renamed junk, and the cost cell read "Diamond". Two exceptions keep the name alone: a name that only repeats the type (a diamond named "diamond" is a Diamond), and the named items whose name is what they are, the server's and community's currencies and the claim blocks (`src/named-items.ts`, the list the Admin/Community Currency and Claim Blocks lenses use, ADR-023). Those match on type *and* name, so a sunflower named "BB Coin" is `Sunflower “BB Coin”`, not a BB Coin. Certificates and vouchers turned into a type of their own by the mapping rules (`trade_conversions.json`) have no name left and are unaffected. Filled shulker boxes keep their label next to their contents, and named bundles stay unpriced. The table, cart, route, flips, trade details and copied adverts show the cost the same way (`describeItemStack()`). A renamed **sold** item is shown the same way too, in the Item column as its type with the seller's name as the quoted label (the style of named shulker boxes and bundles), and as "Dirt “Diamond”" in the cart, route, navigation, flips, bulk dialogs, deal tooltips and copied lines (`getResultTitle()`): the shop data worker sets `resultTypeName` ("Dirt") and `resultLabel` ("Diamond") on the trade, so the page needs no identity code for it. It is still found by its name ("diamond") and by its type ("dirt"), and never raises a price alert for the item it is named after. Trade keys still use the plain name (`trade.costName`, `trade.resultName`), so carts, share links and the history's new trades are unchanged (no `HISTORY_MODEL_VERSION` bump): on live data (2026-12-07) no payment and one sold item (a player head named "Packed Ice") were pooled with the real item, the currencies (Bb coin, Sota, Playtime certificate, Inactivity ticket …) and flips stayed the same, and only the price series of renamed items took their new names.
- Unidentifiable types (potions, tipped arrows, written/enchanted books, suspicious stew, maps, goat horns, fish/axolotl buckets) **cannot be priced** unless they have a custom name or enchantments.
- Filled shulker boxes are valued by their **contents** (× number of boxes), on both cost and result side. Mixed-content boxes are skipped for price *derivation* but still valued (sum of contents) when judging a trade.

### 2. Minimum evidence for every item

Non-core items need **≥ 2 independent shops** (`analysis.minIndependentShopsPerItem`, default 2) before they get a market price. Core blocks keep the ≥ 3 rule from ADR-001. Without enough evidence the Deal cell shows **"—"** instead of a fake `0%`.

### 3. Compare in the same currency first

A single-cost trade is first compared with the **median per-unit price of the same item paid in the same currency** (e.g. hanging roots bought with diamonds), when that pair has enough independent shops. Only otherwise are both sides converted to emeralds (the ADR-001 model). The cell tooltip states which basis was used.

### 4. Reset dashboard baselines

*Superseded: the dashboard and its browser snapshots were removed (ADR-034); the `shop-trades-snapshot*` keys are deleted on load.*

Deviation snapshots from the old model are not comparable, so the snapshot storage key is versioned (`shop-trades-snapshot-dev2`) and the legacy key is removed on load. Otherwise the first visit would report false "price drops".

## Results (same live dataset)

| Metric | Before | After |
|--------|--------|-------|
| Rows ≤ −90% | 104 | 61 |
| Rows ≥ +300% | 852 | 258 |
| 90th percentile deviation | +653% | +175% |

## Consequences

### Positive
- The default "best deals" view surfaces plausible deals instead of artefacts
- Each judgement is explainable via the cell tooltip
- Trades that cannot be judged are clearly marked instead of hidden behind `0%`

### Negative
- Fewer trades get a deviation (≈ 3,300 of 4,700 in stock), because single-shop items and unidentifiable items are no longer judged
- The remaining cross-currency (emerald fallback) judgements still inherit the diamond/emerald inconsistency; they are now the minority

## Alternatives Considered

| Alternative | Why not |
|-------------|---------|
| Exclude diamond-priced trades | Hides a large part of the market |
| Derive the diamond rate from goods instead of direct trades | Changes the exchange-rate matrix, which correctly reflects direct currency trades |
| Require 3 shops for all items | Leaves too few judged trades |
