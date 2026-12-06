# ADR-041: Bulk Buy Planner

## Status
**Implemented** - 2026-12

## Context

Builders think in amounts: "I need 20 stacks of quartz", "two shulker boxes
of glass". The table shows one offer per row, each in its own lot size
(16, 32, a shulker box of 1728), currency and stock. Finding the cheapest
way to get N meant sorting by Deal %, adding rows to the cart one by one
and doing the lot and stock arithmetic in one's head, across currencies
that do not compare at a glance.

A follow-up will import a Litematica material list (the blocks a
schematic needs) into the same planner, so the planner has to take many
items at once and name them the way such a list does: by Minecraft item
id (`minecraft:oak_log`) or display name.

## Decision

### 1. Entry point and dialog

The trade row menu (`rendering/trade-context-menu-view.ts`) lists **Buy in
bulk…** under the sold item, when that item can be named exactly
(`getBulkItem()`, `bulk/bulk-item.ts`): a plain item, or the contents of a
shulker box with one kind of contents. Mixed shulker boxes, named bundles
and unnamed potions or books cannot (ADR-019's unidentifiable items), so
they get no entry.

The dialog (`bulk/bulk-dialog.ts`, the shell of ADR-036) is a lazy chunk
(ADR-021), loaded by `app/bulk-buy.ts` on the first click. It creates its
`<dialog>` element itself, so `index.html` does not grow. The amount is
typed in items, stacks of the item's stack size (`getMaxStackSize()`,
ADR-038) or shulker boxes (27 stacks). The amount field takes the focus,
since typing it is the dialog's first step. The plan is redrawn on every
input.

### 2. Which offers count

An offer is a trade that:

- sells the item, alone or as the only contents of a shulker box, matched
  by valuation name in base units (`getItemComponents()`): the display
  name, a seller's name and the non-cosmetic enchantments must match, and
  a Diamond block counts as 9 Diamond (reversible block conversions,
  ADR-019), so blocks and their base serve each other's needs. The dialog
  says so under the item. Names are compared the same way on both sides
  (`toItemKey()`: case, `minecraft:`, underscores and runs of spaces
  ignored), so a seller's name with odd spacing still finds its own offers;
- is tradable (`isTradable()`): in stock and without a full chest
  (ADR-038). Full chests are counted and reported, sold-out trades are not;
- has a cost that can be priced in the reference currency (section 3).
  Offers without a rate are counted and reported;
- is not in a shop the player hid (ADR-042): `planBulkPurchase(…, { isHidden })`
  leaves those out before anything is counted, and the dialog waits for
  `whenHiddenShopsKnown()` before its first plan.

**Stock is per shop and stack, not per trade.** Trades of one shop that
hand out the same stack (`getStackKey()`, `chest-space.ts`: type, name,
enchantments, lore) draw on one pile: lots of 1 and of 64, or one price in
Emerald and one in Diamond. The pile holds the largest stock × amount among
those trades, as `getMinimumSlots()` counts it (ADR-038), and each purchase
takes its `resultItem.amount` from it (a shulker box is its own stack, apart
from loose items). A shop with "1 Diamond" at stock 640 and "64 Diamond" at
stock 10 holds 640 diamonds, not 1280. Admin shops have unlimited stock
(ADR-024): their `stock` is a placeholder.

### 3. Comparing currencies

Each offer's cost per purchase (both cost items, shulker contents
included, in base units) is converted into one **reference currency**
(`bulk/bulk-rates.ts`), and offers are ranked by that cost per unit of the
item. The reference defaults to the currency most of the item's tradable
offers are paid in; the dialog lists the other currencies of the exchange
rates the offers use, and Emerald.

A conversion is **firm** when the cost is the reference itself (or its
block), or when both currencies have a tight emerald rate: the same test
ADR-037 uses before comparing prices in cash. Otherwise it is an
**estimate**, shown as "≈": a rate composed through the currency graph
(its mid rate), or failing that the emerald item values. The page restores
the valuation from the worker's price tables (`restoreValuation()`) once
per data load, shared with the exchange rates dialog
(`app/restored-valuation.ts`); the valuation code stays out of the initial
bundle.

### 4. Filling the need

`planBulkPurchase(needs, trades, converter)` (`bulk/bulk-plan.ts`, pure):

1. Offers are sorted by cost per unit in the reference currency; ties go to
   firm rates, then smaller lots (less overshoot), more stock and the trade
   key, so the plan never depends on the order of the feed.
2. Walking that list, each offer gives as many **whole** purchases as fit
   in what is still needed, within its stock and what is left in its pile.
3. When a remainder is left that is smaller than the offer's lot, one more
   purchase of this offer (overshooting) is compared with covering the
   remainder from the later, dearer offers by the same rules: the cheaper
   wins, and at equal cost the smaller overshoot. Covering beats falling
   short.
4. What no offer can supply is the **shortfall**.

This is greedy, not an exact knapsack: it can miss a cheaper mix that
drops a full purchase of a cheap offer to save an overshoot. The step 3
look-ahead catches the case that matters in practice, a cheap shulker box
or stack against a few missing items, in linear time. Distance is not
weighed: the plan is the cheapest, and the Route tab plans the trip.

The API takes a **list** of needs (`{ item, amount }`, item by valuation
name, display name or Minecraft id) and returns one plan with lines per
need, totals per currency and the total in the reference currency. Needs
are planned in order and share the shops' piles, so a
material list asking for Diamond and Diamond blocks never counts the same
diamonds twice.

### 5. Into the cart

**Add all to cart** sets each planned trade's cart quantity (trade uses) to
its purchases, adding trades that are not in the cart yet, as "Add both to
cart" does for flips. A toast confirms it and offers **Show route**, which
opens the cart on its Route tab.

## Consequences

- "N of X" is two clicks and a number; the cart and route take it from
  there.
- The Litematica import only needs a parser that produces `BulkNeed[]` and a
  dialog for many items; matching, currency comparison and stock sharing
  are done.
- Prices across currencies are only as good as the exchange rates: thin
  currencies are marked "≈", and offers paid in items without any rate are
  left out (and counted) rather than guessed.
- Possibly later: weigh distance (cost per block walked), and a "close
  enough" mode that drops overshoot for a slightly dearer plan.
