# ADR-041: Bulk Buy and Sell Planner and Cheaper Cart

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

The other way round is as common: "I have 20 stacks of diamonds, where do
I get the most for them?" The first version only opened from a trade row's
menu (right-click, long press), where few found it; the product owner asked
for it in the search, where the item is typed, and for selling too.

## Decision

### 1. Entry points and dialog

Each search field has a small line-icon button just before its ✕, drawn in
`index.html` like the ✕ (same size and style; on a phone its touch area is
44 px tall, and 44 px wide while its field is in use):

- in **Buying**, **Buy in bulk** ("Buy a bulk amount of glass"): buy an
  amount of an item the results sell;
- in **Paying**, which holds what you hand over, **Sell in bulk** ("Sell a
  bulk amount of diamond"): sell an amount of an item the results take
  (section 7).

The button shows while its field has text (excluded terms aside) and the
search has results: `updateBulkButtons()` (`app/search-setup.ts`) only
reads the result count the search reports, so typing costs nothing more.
All else loads on the first click (`app/bulk-trade.ts`, `loadOnce`, a
failed load is told with `toastLoadFailure` and tried again on the next
click): `app/bulk-trade-dialog.ts` then tells apart the items the field's
current results show, after all scopes, exclusions and hidden shops
(`findBulkVariants()`, `bulk/bulk-variants.ts`, pure): the sold items for
Buying, for Paying the cost items the query names (both when neither does
alone). Items are told apart by the planner's identity (section 2,
`getSoldStack()`): a plain item with its block and shulker boxes of it is
one item, named as the query names it ("diamond block" plans Diamond
blocks), else as most of its results do; anything named, enchanted or with
lore is only itself. Mixed shulker boxes, named bundles and unnamed potions
or books cannot be named exactly (ADR-019's unidentifiable items); when
nothing else is left, a toast says so. The trade row menu no longer offers
**Buy in bulk…**.

The dialog (`bulk/bulk-dialog.ts`, the shell of ADR-036) serves both modes
and is part of that lazy chunk (ADR-021). It creates its `<dialog>` element
itself. It is built for touch and few words:

- When the search names **several items** ("elytra": a plain Elytra and
  one with Mending · Unb III; "sword": many), the dialog offers a
  picker (`bulk/bulk-chips-view.ts`) under the amount: one chip per item (the shared
  `.dialog-chips` of ADR-036), as the table names it with its
  enchantments' badge and how many results show it, wrapping onto as many
  lines as it needs (the body scrolls, never the chips: a scrolled box of
  chips hid the third item), a radio group the arrow keys move.
  The item named in full comes first and is chosen (a plain one before an
  enchanted one), else the one most results show. With one item there is
  no picker. The amount comes before the picker: it takes the focus on
  opening, and with the picker above it ninety swords' chips scrolled the
  body to it on opening, the chosen item out of sight.
- The **title** reads "Buy in bulk" or "Sell in bulk" with the item as
  its muted subtitle on the same line (ADR-036), as the table names it, its enchantments as the table's short muted badge
  ("Elytra  Mending · Unb III"), never the valuation name ("[mending 1,
  unbreaking 3]").
- The dialog takes the full height like the other list dialogs
  (`.app-dialog--tall`, ADR-036), so it does not resize as the plan changes.
- The **amount** is the shared stepper (− field +, 44 px targets on a touch
  screen, a numeric keypad
  on phones, 1 to 9999) and its **unit** a segmented control (a radio
  group: arrow keys move the choice, the shared `.dialog-segmented`) offering only the units that make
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
  section 3; "Sell 128 Diamond · 3 shops" and what it brings in when
  selling) next to **Add to cart**, full width on a phone. Its three
  lines (what, the total, the total at the rates) are always drawn, one
  line each, so it keeps its height whatever the plan (dialog-design
  skill); nothing for sale leaves them empty and the button disabled. A
  polite live region reads the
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
without a name, and lines of quantity 0, stay out, and so do **sales**:
lines whose result is money and whose cost is not (`isCurrency`, the
test of section 2), as Sell in bulk adds them. Their result is what the
user is paid, not an item to buy, and comparing them would suggest
"cheaper ways to get" the diamonds a sale brings in. So do the steps of a
sequence (`getPurchaseLines()`): a line whose item another line pays with,
or that pays with an item another line gives, is part of a flip or trade
chain (ADR-047), where what it gives only pays the next step; buying that
elsewhere would save nothing and break the sequence. A purchase paid with
what a sequence gives (sand bought with the diamonds a chain makes) counts
as a step too. All needs are planned at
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
Unb III", never the valuation name's "[mending 1, unbreaking 3]"), which
is what you get; under it what you give now, muted and struck, then its
shops; what you give in the suggestion, then its shops and a
chip, "−40 %" in the good-deal colour ("≈ −40 %" for an estimate) or
"can't buy in full" in the warning colour. What you give comes first on
both lines and lines up in a column, so the two costs compare at a glance
(they used to follow the shops); the item is not repeated as "→ 1 Elytra"
on each line, as the row's title already says it. The chip's tooltip holds the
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

### 7. Selling in bulk

"I have N of X: where do I get the most for it?" `planBulkSale(sale,
trades, converter, { isHidden, isCurrency })` (`bulk/bulk-sell.ts`, pure)
takes the same item names as a need and follows the same rules, the other
way round:

- A **buyer** is a tradable trade (in stock, chest not full: a full chest
  refuses the payment, ADR-038, and is counted) whose cost is the very item
  (section 2's identity: a plain item also as its block or an unnamed box
  of it, in base units; anything else only as its exact stack). Each trade
  takes its cost's amount of it (both cost items when both are the item).
  A trade that wants another item besides it is left out and counted ("1
  also want another item"); one that only turns the item into another form
  of itself (9 Diamond for a Diamond block) is no sale and ignored. Shops
  the player hid are left out.
- It pays **currency** (`isCurrency` on its result, the test of section 2).
  Buyers that pay in goods are only used when nobody pays money for the
  item, with one muted line ("Nobody pays currency for it: these shops pay
  in goods"). They are not counted as skipped: for an item that is money
  itself, they are every shop that sells something for it.
- It pays in the **payout currency** the player gets paid in, and buyers are
  ranked by **what they pay per unit of the item, exactly, highest first**;
  ties go to smaller lots, more stock and the trade key. The dialog offers
  the payout as a "Get paid in" row of chips (the item picker's style,
  `bulk/bulk-chips-view.ts`): only the currencies the item's buyers pay in
  alone (`findPayoutCurrencies()`: a currency with its block and boxes of
  it, tradable buyers of shops not hidden), each with its number of buyers,
  most buyers first, a core currency (`core_currencies.json`) before a
  coin, token or certificate on a tie. The first is the default. The row
  is one line, never scrolled: the first currencies that fit beside
  "More (n) ▾" and "Any currency" (four at most, three on a phone, one at
  least, measured in the open dialog: `fitPayoutRow()`), the chosen one
  always among them; More (`aria-expanded`) shows the rest inline,
  wrapping. Diamond on the live data has 15 payout currencies; a scrolled
  row of chips hid "Any currency" and cut the third row. The item
  itself and its other forms (Diamond and Diamond block when selling
  Diamond) are never a payout: those trades are no sale. The row is hidden
  when the buyers pay in one currency. With a payout, the plan's amounts
  are in that one currency, so there is no "≈" and no "in total" line.

  Ranking payouts across currencies at the exchange rates is not to be
  trusted: the first version did so and, for 128 diamonds, recommended 4
  sponsor tokens and 3,456 iron blocks, "≈ 8,674 Emerald block in total".
  On paper they won; nobody selling diamonds means "get iron". The rates
  behind such a comparison are thin estimates, and a payout in a currency
  the player does not want is no gain.
- **Any currency**, the last chip, keeps that comparison for those who want
  the theoretical best: every buyer's payout is converted into the
  currency most buyers pay in (`rankPayoutCurrencies()`), ranked by that
  value per unit with firm rates before estimates, shown with "≈", and the
  footer adds the total in that currency. A payout without a rate is left
  out and counted. When no buyer pays money, the plan is in any currency
  with the buyers paying in goods.
- Item names in the dialog are the table's: the rows, chips and totals use
  the same display names (`formatName`, `currencyDisplayName`), drawn as
  text. A name from the feed such as "<<Sponsor Token>>" reads
  "<<sponsor token>>" there as in the table.
- Walking that list, each buyer takes as many **whole trades** as fit in
  what is left to sell, within what the shop can pay: its stock, and its
  pile of the stack it pays with, shared by its trades that pay the same
  (`bulk/bulk-piles.ts`, the piles of section 2 seen from the shop's
  side). Admin shops have no limit (ADR-024). A trade never takes more than
  is left, so the plan never sells more than offered; what no buyer takes
  is the **leftover**, one warning line above the rows ("No buyer for 12
  left"). When every buyer's lot is larger than the amount, the dialog says
  so ("Buyers take at least 64 at a time").

This is greedy too: a smaller, lower paying lot can be left unused where a
different mix would sell everything, but the list is walked to its end, so
small lots take what large ones leave.

Each shop's row shows what you **get** ("+ 14 Diamond block") with the
trades muted under it ("2 × 7", and "takes 128" when a trade takes a lot);
the footer shows "Sell 128 Diamond · 3 shops" and what the plan brings in,
in the payout currency (in any currency: per currency, with one "≈ … in
total" line when it is two, section 3). **Add to cart** works as when buying: the cart and its route
plan the visit, and a cart line of a sale reads like any cart line,
give → get: what is handed over, then what is received in bold
("64× Golden carrot → **2× Emerald**"). The cart and the shared cart
later became shopping lists instead (below).

A cart line is a shopping line, as in a shop's basket: what you buy on the
left, bold in the text colour with its enchantment badge ("**1× Elytra**
Mending · Unb III"), the shop muted under it (it tells otherwise identical
lines apart and says where to go), the price of one purchase on the right
(muted, regular: "16× Diamond block"), then the stepper for how many
times. The lines and the totals share one grid (`.cart-sheet`, CSS
subgrid), so the prices form one column on the product's line, and the
totals sit under a rule in the same columns: ITEMS under what you buy,
TOTAL COST under the prices (they were two boxes side by side). A line
has no total of its own: the stepper says how many, the totals add up.
On a phone the price has no room for a column: what you buy takes the top
line, the price the next one and the shop the last, beside the stepper,
and the totals are two columns under the rule. The shared cart's rows
read the same, with "×3" under the price.
The cart lines first read "1728× Emerald block / ← 8× Diamond block ·
Spring Cleaning" (right to left), then as a trade line, give → get ("16×
Diamond block → **1× Elytra**"); that read as an exchange, not as
something you buy, and with enchantments it hid the product in the middle
of the line. The Route tab's stops are visits and stay trade lines
(`trade-line.ts`, `rendering/trade-line-view.ts`), give → get **in all**
(amounts × purchases), as do Flips and the copied route.

## Consequences

- "N of X" is a search, a click and a number, to buy or to sell; the cart
  and route take it from there. Finding which item a search means costs
  nothing until the button is pressed.
- The initial bundle only gains the two buttons' markup, their visibility
  and the lazy loader (about 0.13 kB brotli).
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
