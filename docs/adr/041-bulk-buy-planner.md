# ADR-041: Bulk Buy Planner and Cheaper Cart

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
`<dialog>` element itself, so `index.html` does not grow. It is built for
touch and few words:

- The **title** is the item as the table names it, its enchantments as the
  table's short muted badge ("Elytra  Mending · Unb III"), never the
  valuation name ("[mending 1, unbreaking 3]").
- The **amount** is a stepper (− field +, 44 px targets, a numeric keypad
  on phones, 1 to 9999) and its **unit** a segmented control (a radio
  group: arrow keys move the choice) offering only the units that make
  sense (`getAmountUnits()`): items, stacks of the item's stack size
  (`getMaxStackSize()`, ADR-038) only for an item that stacks, and shulker
  boxes (27 slots, so 27 of an unstackable item). Another unit than items
  shows what it comes to ("= 128 items"). With a fine pointer the field
  takes the focus; on a touch screen the body does, so no keyboard covers
  the plan.
- The **plan** is redrawn on every change: one compact row per shop
  location (its trades there together: several lots or prices show their
  cost summed per currency and "2 lots"). The shop name has its owner
  muted under it (no icon; the coordinates for a shop without an owner,
  nothing when the owner is its only name, and the X, Z added when a
  chain with the same name and owner appears in several places); it opens
  the shop on the map over the dialog (the single-shop entry route stops
  use). On the right what it costs in the trades' own currencies, with
  "purchases × price" and, when a purchase is a lot, what it gets
  ("2 × 7 · gets 128"). A shortfall is one warning line
  above the rows ("Only 3 for sale right now"); left-out offers one muted
  line ("2 offers skipped", the reasons in its tooltip).
- The **footer** sums the plan up ("2 Elytra · 2 shops" and the total, see
  section 3) next to **Add to cart**, full width on a phone. Nothing for
  sale is one line and a disabled button. A polite live region reads the
  new total once the amount has settled.

The texts are pure functions in `bulk/bulk-summary.ts`.

### 2. Which offers count

An offer is a trade that:

- sells the item, alone or as the only contents of a shulker box, matched
  by **identity** (`getSoldStack()`, `bulk/bulk-item.ts`). A **plain**
  item (no seller's name, no lore, no enchantment, not even a cosmetic
  one) is named by its type, by display name or Minecraft id, and counts in
  base units: a Diamond block counts as 9 Diamond (reversible block
  conversions, ADR-019), and an unnamed shulker box with one kind of
  contents counts as those items, so blocks, boxes and their base serve
  each other's needs. The dialog says so under the item. Any other stack
  (a seller's name, lore, enchantments, a labelled shulker box) only ever
  fills a need for that **exact stack** (`BulkNeed.stack`): type, name,
  enchantments in any order and lore all equal, and never as a block or
  box. A name can be given to anything, so a dirt named "Diamond" is never
  a diamond, a sword with lore is never a plain sword, and a box labelled
  "Vote diamonds" may hold diamonds that are not plain. Names are compared
  the same way on both sides (`toItemKey()`: case, `minecraft:`,
  underscores and runs of spaces ignored);
- is tradable (`isTradable()`): in stock and without a full chest
  (ADR-038). Full chests are counted and reported, sold-out trades are not;
- has a cost that can be priced in the reference currency (section 3).
  Offers without a rate are counted and reported;
- in the dialog, is **paid in currency**: every cost item is a core
  currency (`core_currencies.json`, plain, as its block or an unnamed
  shulker box of it, `getCoreCurrencies()`) or an item of the Admin
  Currency or Community Currency lens (ADR-023: coins, certificates,
  tickets), as `createCurrencyTest()` (`bulk/bulk-rates.ts`) tells it and
  `planBulkPurchase(…, { isCurrency })` applies it. Offers paid in goods
  (58,752 Cobblestone, a box of logs, hay blocks) fill a need nobody wants
  to pay that way and turned a diamond plan into nine currencies; they are
  counted with the skipped offers ("paid in goods, not currency"). When no
  offer of the item is paid in currency, the plan uses them after all and
  one muted line says so, so a barter-only item still gets a plan. The
  cheaper cart (section 6) applies the same test;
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
item. The reference is the currency most of the item's tradable offers are
paid in (`rankReferenceCurrencies()`, Emerald when none is).

The dialog does not ask for it. An earlier "Compare in" choice only changed
the basis of this ranking, and users could not tell what it did, so it was
dropped: each shop's row shows its own currencies, and the total is shown
per currency ("14 Diamond block + 32 Emerald"). Only a plan paid in two
currencies adds one muted line with all of it in the reference currency
("≈ 18 Diamond block in total", "≈" when a rate is an estimate); with more
currencies the footer shows that sum ("≈ 8.4 Netherite ingot", "in 6
currencies") and lists them in its tooltip, since a list that long does not
fit a phone's footer.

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

The API takes a **list** of needs (`{ item, amount, stack? }`: a plain item
by valuation name, display name or Minecraft id, or an exact `stack`) and
returns one plan with lines per
need, totals per currency and the total in the reference currency. Needs
are planned in order and share the shops' piles, so a
material list asking for Diamond and Diamond blocks never counts the same
diamonds twice.

### 5. Into the cart

**Add to cart** sets each planned trade's cart quantity (trade uses) to
its purchases, adding trades that are not in the cart yet, as "Add both to
cart" does for flips. With a shortfall it adds what is for sale. A toast confirms it and offers **Show route**, which
opens the cart on its Route tab.

### 6. Cheaper cart

Most carts are not planned: trades are added one by one, from whichever
row was in view. The cart therefore offers a **cheaper cart** for the same
items when the planner finds one.

`findCheaperCart()` (`bulk/cheaper-cart.ts`, pure) turns the cart into
needs: per item the amount its lines receive, `quantity × resultAmount`,
lines of one item summed. Items are told apart as in section 2: a plain
item in base units, anything else as its exact stack, so only the very
same stack can replace it. Lines that give a mix (a shulker box of several items) or an item
without a name, and lines of quantity 0, stay out. All needs are planned at
once, so they share the shops' piles (section 4), cheapest only: distance
is not weighed. The reference currency is the one most of the cart's
trades are paid in (`rankReferenceCurrencies()`), so the saving reads in
the cart's own money.

Each item's plan is compared with what its cart lines cost in that
currency. A **swap** (the item's lines replaced by its plan) is suggested
when:

- the plan gets all of it, the lines could too, and it saves at least
  **5 %** of what the lines cost **and** at least **1 unit** of the
  reference currency (`CHEAPER_CART`): a smaller saving is noise, and less
  than one item of the currency saves nothing at the counter; or
- some lines **cannot be made in full** now and the plan gets more. A
  cart line keeps the trade as it was added; its current state comes from
  the data loader by trade key: gone (its price changed or it was removed),
  sold out, a full chest (ADR-038), or less stock than its quantity (admin
  shops are unlimited, ADR-024). Such a swap is suggested even when it
  costs more, since the cart cannot be bought as it is.

Lines whose cost has no rate into the reference currency are not priced,
so their item is only swapped to fix it. Suggestions only use offers
**paid in currency** (`findCheaperCart({ isCurrency })`, the test of
section 2), with the same fallback: an item nobody sells for currency is
planned from the offers paid in goods. Excluded trades (`isExcluded`:
the shops the player hid, `isHiddenTrade` of ADR-042) are never suggested;
the notice waits for the hidden shops to be read, as for the current data.

The notice is the first thing on the Cart tab: one line with a tag icon,
"Save 40 % on 1 item" (or "on 3 items"), with "≈" when a rate behind it
is an estimate, a **Review** text button and **×** ("Hide suggestion",
until the suggestion changes). The saving is a share of what the swapped
items cost now; no amount in the reference currency is shown there, as
the user may not hold that currency at all. When an item can't be bought
in full the line says that first ("1 item can't be bought in full · 2
cheaper") and takes the warning colour. **Review** (`aria-expanded`)
opens one row per item in the bulk dialog's row style
(`bulk/cheaper-cart-summary.ts`, pure, writes the texts): the item as the
table names it, with the enchantments' short badge ("1 Elytra Mending ·
Unb III", never the valuation name's "[mending 1, unbreaking 3]"); its
shops and cost now, muted and struck; the suggested shops and cost with a
chip, "−40 %" in the good-deal colour ("≈ −40 %" for an estimate) or
"can't buy in full" in the warning colour. The chip's tooltip holds the
amount in the reference currency and what "≈" means, so there is no
footnote. A change in stops shows only when there is one ("+1 stop").
One primary button makes the swaps, "Swap 1 item" or "Swap all 3 items";
with several rows each also has its own **Swap**, so a single item has
exactly one. Buttons are 44 px for touch, and at phone width the row's
Swap moves beside the item so its lines take the whole width. A swap puts
the plan's trades where the item's first line was (`applySwaps()`). The
toast ("Cart updated") offers **Undo**, which puts back a copy of the cart
as it was, quantities and order included. The focus goes to the next
row's Swap (or the primary button, or Review after Undo), else to the
dialog's body.

The notice is a lazy chunk (`cart/cheaper-cart-notice.ts`, wired by
`app/cheaper-cart.ts`), loaded when the cart dialog opens; the initial
bundle only gains the `import()` and one hook the data loader's callback
calls after new data (`App.onShopData`). It compares nothing before
`dataLoader.whenFresh()` (ADR-026): the service worker's stored copy may
be days old, and a swap made from it could put trades in the cart that are
gone or dearer. After that it compares again only when the cart, the shop
data or the restored valuation changed, once per burst of cart changes,
and only while the cart dialog is open on its Cart tab.

## Consequences

- "N of X" is two clicks and a number; the cart and route take it from
  there.
- The Litematica import only needs a parser that produces `BulkNeed[]` and a
  dialog for many items; matching, currency comparison and stock sharing
  are done.
- Prices across currencies are only as good as the exchange rates: thin
  currencies are marked "≈", and offers paid in items without any rate are
  left out (and counted) rather than guessed.
- The cart's cheaper cart reuses the planner, so it shares its limits: a
  greedy plan, and no weight on distance. A swap can add a stop; the review
  says so, and the user decides per item.
- Possibly later: weigh distance (cost per block walked), and a "close
  enough" mode that drops overshoot for a slightly dearer plan.
