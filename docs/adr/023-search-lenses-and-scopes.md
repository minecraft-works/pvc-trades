# ADR-023: Lenses, Shops and Filters in the Search Field Menus

## Status
**Implemented** - 2026-11 (price change filter, §7: 2026-12; excluded categories: ADR-042)

## Context

Buying a themed set of items ("everything for redstone") was slow. Text search
only finds items that share a word: `coral` finds all coral, but `redstone`
misses hoppers, pistons, observers, comparators, rails and slime blocks.

The quick bar under the search fields had grown into a row of fixed toggles
(Deals, Best per item, Shulkers, New) plus a shop/owner chip. Every new
filter would have added another permanent button.

## Decision

### 1. Three kinds of scope: WHAT, WHO and HOW

Everything that narrows the results besides the typed text is one *search
scope* (`src/search/scope.ts`, held by `searchScopeStore`):

| | Question | Options | How many |
|---|---|---|---|
| **WHAT** — lens | What kind of item? | 14 built-in lenses | one per side (Buying, Paying) |
| **WHAT** — biome | Where does it come from? | 29 biomes (section 6) | one per side, on top of the lens |
| **WHO** — shop | Who sells it? | an owner, or one of their shops (the admin shops are one owner, ADR-024) | one |
| **WHERE** — Nearby | How far away? | within 250 to 5k blocks of spawn or the player (ADR-043) | one |
| **HOW** — trade filters | Which trades are good? | Deals, Best per item, Shulkers, New | any |
| **HOW** — price change | Which prices are moving? | dropped or rose, over 1 h, 24 h or 7 d (section 7) | one |

All three intersect. "Redstone + Valiant + Best per item" is the
cheapest offer for each redstone item in Valiant' shops.

### 2. Lenses are built-in, ID-based and may overlap

`src/search/lenses.ts` defines 14 lenses: Map Art, Flowers,
Food, Redstone, Gear, Enchanting, Potions, Admin Currency, Community
Currency, Claim Blocks, Ores & Minerals, Music & Discs, Collectables,
Rarities.

- **A lens earns its place by collecting a set that typing can't.** Text
  search already finds one item or one word (`oak`, `wool`, `stone`); a lens
  gathers items that share a purpose but not a name: every flower, disc or
  redstone component, every certificate. Generic or broad themes (building
  blocks, decoration, nature, storage, transportation, brewing ingredients,
  mob drops) were left out on purpose (2026-11-28 review): they either match
  thousands of unrelated trades or are one word away in the search field.
- The set fits this server: a peaceful, long-running SMP with a
  player-driven economy, where map art is a trade of its own. Armor, weapons
  and tools are one **Gear** lens (PvP is limited to arenas, so weapons alone
  are a niche). **Ores & Minerals** leaves out diamonds, emeralds and their
  blocks: they are the everyday money, so on the Paying side the lens would
  match nearly every trade. **Claim Blocks** are the ores that claim land
  when placed (coal, lapis, redstone, diamond and nether gold ore), plus any
  ore sold under a "… Protection Block" or "… Claim Block" name (the admin
  Claim Master sells the Chunk Protection Block as copper ore), so they are
  not in Ores & Minerals.
- A lens matches on the vanilla item ID (exact IDs plus prefixes/suffixes such
  as `_pickaxe`), never on the display name, so renamed items still count.
- Exception one: **Map Art** also takes bundles the seller named
  (`namedBundles` in its rule). The data never lists a bundle's contents, but
  on the 2026-11-28 data 130 of 131 named bundles are map art sets (89
  titles, mostly from map art shops); the one doubtful bundle is "Garden in a
  bag". Large map art is sold this way: a filled map costs a median of
  1 diamond, a named bundle 7. Unnamed bundles (mostly empty bundles sold as
  items) and blank maps (a supply) stay out. Map Art covers about 520 trades:
  389 filled maps, 131 named bundles and shulker boxes of filled maps.
- Exception two: currencies and named claim blocks (`NAMED_ITEMS` in
  `src/named-items.ts`) are
  vanilla items with a fixed name. They match on item type plus name, and
  sit in their own lens only: a Vote Certificate is not in Ores, Lux not in
  Collectables, a BB Coin not in Gear. In a shulker box the content key of a
  named item is its name, so a box of Bank-O'-Notes counts too. Diamonds and
  emeralds are neither kind of currency.
  - **Admin Currency** is issued by the server: earned by playing, voting or
    events (Playtime, Inactivity and Vote Certificates, Event and Trick or
    Treat Coins, Writer's Quill, Influencer's Apple) or from the admin shops
    and the bank (Bank-O'-Notes, Super/Hyper/Uber-Emeralds, Big Fat Diamond,
    Nepero, Caddozzo, Lux, Sponsor Tokens, Voucher Credits). The list follows
    the PVC wiki's Server Currency page and what the admin shops ("Server
    Admins", ADR-024) sell and accept.
  - **Community Currency** is issued by players and unions: BB Coin
    (BareBones Farms), SoTA (echo shards, traded at about 7 diamonds),
    $LlamaCoin, GCU Coin (Games & Competitions Union),
    Investigation Coin and Red Eye Coin. Players can mint a coin any time,
    so this list needs upkeep; an unknown coin stays in the lens of its
    vanilla type until it is added.
  - Exception three: **Collectables** and **Rarities** were split (2026-12) so
    "Collectables" means one consistent set across the site. **Collectables**
    matches the server's own items by the same contract as the Collectables view
    (`serverItemReasons` in `src/contracts/server-items.ts`, ADR-057: lore,
    glint, over-max enchantments, `DRAGON_EGG`; shulker boxes and maps left out),
    overlapping with currencies and claim blocks when they are server items.
    **Rarities** matches vanilla rarities and trophies (plain spawn eggs, totems,
    elytra, beacons, armor trims, pottery sherds, heads and skulls) while
    leaving out collectables. Earlier `?lens=collectibles` links alias to
    `collectables`.
- The list (`src/named-items.ts`) is also what the valuation prices under the
  name alone (ADR-018): any other renamed item is priced as its type with its
  name, "Dirt “Diamond”".
- An item can be in several lenses (elytra: Gear and Rarities; tipped
  arrows: Gear and Potions). Overlap is fine because a lens is a view, not a
  category tree.
- A filled shulker box counts by its contents (any item inside matches), except
  in Collectables where shulker boxes are left out.
- Lenses don't try to cover everything: on the 2026-11-28 data about half the
  trades are in no lens, and they stay reachable by typing.
- Lens IDs are part of shared URLs. When lenses merge or rename, the old IDs
  resolve to the current lens (`armor`, `weapons`, `tools` → `gear`; `books` →
  `enchanting`; `collectibles` → `collectables`); a dropped lens (`transport`)
  is ignored.
- There are no user-defined lenses. Fixed presets keep the menu short, the URL
  shareable and the definitions testable.

### 3. One picker per field: the field's own menu

There are no new buttons. Each search field is the picker for its side:

- **Click Buying or press Alt+↓** to open its menu. It lists, most important
  first: the filters as pills (new trades, *Price change ›*, deals, best per
  item, shulkers), the categories (four busy ones as large tiles, the rest as
  a compact list), then "Browse by": *Biomes ›*, Admin shops and *Shops &
  owners ›*, everything that opens a list or narrows to a seller. Rows that
  open a list end in › and share one section, so they are easy to tell from
  the toggles; Biomes no longer hides among the categories.
- **Click Paying** to open its menu: the "Categories" list and "Browse by"
  with the Biomes row, and nothing else.
- Categories and filters are picked in place: the menu stays open, so a
  category and a filter (Food + Deals) take one menu visit. A field has one
  category at most, so picking another replaces it and picking the active
  one clears it; filters combine freely. Picked rows all look the same:
  bold, a ✓ and a neutral grey tint (categories, filters and Admin shops
  alike; colour is left to the pills), rather than a radio button (which
  can't be cleared by clicking it again) and checkboxes.
- Each category shows how many results picking it would give for the
  current search: the typed text of both fields, the shop, the trade
  filters, the header toggles and the other field's category
  (`SearchSortHandler.createSearchMatcher`, so the count always equals the
  result count). With Best per item it counts items.
- Both menus use the same category list, so they look alike and a lens is one
  tap away on either side. In the UI a lens is called a *category*: the menu
  heading says "Categories" and the pills ("buying Redstone") say what it
  does. "Lens" stays the term in code and docs.
- The Buying menu has tiers, because its options are not equally important:
  the filters come first as pills (their Alt+1…4 shortcuts keep the order of
  `TRADE_FILTERS`, shown in the tooltip), four categories (Admin Currency,
  Claim Blocks, Collectables, Map Art; `FEATURED_LENSES`) are
  large two-column tiles, and the other categories are a muted three-column
  list. Categories and biomes are listed by name, filling each column top to
  bottom, so a long list is easy to scan and ↓ moves down a column (sellers
  by their trade count). The 29 biomes sit behind a *Biomes ›* row (section
  6): shown with the categories they made the menu three times as tall and
  hard to take in. Each tier is its own section in the list (`data-section`:
  filters, featured, more, browse), so the menu hangs from the search bar in
  one column (620 px) and shows without scrolling; its submenus open in the
  same place and width, whether their rows are tiles or a list (ADR-066 §3). Counts, shortcuts and
  headings are a step dimmer than the names, so the names carry the menu.
  Menu rows have no icons: the names are short and clear, emoji look
  different on every platform and nothing like Minecraft, and the space is
  better spent on the name. Only the back arrow (‹) stays. Alt+1…4 hints
  are hidden on touch screens.
- On phones the menus span the whole search card instead of their field, and
  their height follows the room the on-screen keyboard leaves (the keyboard
  only shrinks the visual viewport, so `autocomplete.ts` measures it and sets
  `--menu-room`), without a fixed cap, so they only scroll when the screen is
  too short. The first touch in an open menu (a tap or a scroll) makes
  the field let go of focus: the keyboard hides and the menu grows to its
  full height, while it stays open until a tap outside it, a pick that
  closes it, or the other field. Tapping the field brings the keyboard back.
  Typing stays one tap; browsing doesn't fight the keyboard.
- **Typing** keeps the menu: up to five matching item names on top, then the
  same menu with counts for the new text, and under "Browse by" the shops,
  owners and biomes whose name matches it. Picking a category or filter keeps the text;
  picking a shop found by its name clears it. The counts replace the earlier
  keyword lookup ("piston" → Redstone): typing "piston" leaves Redstone as
  the category with results.
- Shops and trade filters narrow the whole trade, not one side, so they live
  only in the Buying menu (the main entry point). Paying offers only what is
  about payment: lenses that check the cost items.
- A click or tap outside an open menu only closes it. A backdrop catches it,
  so it doesn't also open the trade row or map underneath; on phones, where
  the menu covers most of the page, the backdrop dims the page.
- On a touch screen there is no Esc and the menu leaves hardly any backdrop to
  tap, so a bar at the bottom of the screen ("Show 163 trades") closes it,
  and so does Back: an open menu takes a history entry of its own, which Back
  removes while keeping the picks. A menu that changed nothing leaves its
  entry for the next search to reuse.
- Esc goes back one step: out of a submenu to the menu (the search typed
  before it is put back), then it closes the menu or the suggestions and
  keeps the search, and the next Esc clears the field. Enter always closes the menu: it
  picks the highlighted row, if any (a category or filter too, which a click
  picks in place), and otherwise just keeps the typed search. ↓ in a field moves into the menu,
  or into the results when there is nothing typed to complete: no item name, and no shop or
  owner the text names (those rows are completions too, else the keys could never reach them). `/` and
  Ctrl+F only focus the field.

### 4. One pill row shows the state

The fixed toggle row is gone. Below the fields, one pill per active scope:

```
[buying Redstone ✕] [paying with Ores & Minerals ✕] [by Valiant ✕] [Best per item ✕]
```

- Order WHAT → WHO → HOW, and colour by kind: violet lens, blue shop, neutral
  filter. The prefix word ("buying", "paying with", "by", "at") carries the
  meaning too, so colour is not the only cue. The price change pill
  ("Price ▼ 24 h") comes last.
- Clicking a pill opens the menu to change it; ✕ removes it; Backspace in an
  empty field removes that field's last pill.
- With nothing active the row is hidden.
- Alt+1…4 still toggle the four filters from anywhere.

### 5. URL and swap

The scope is part of the URL (`lens`, `paylens`, `biome`, `paybiome`,
`owner`, `shop`, `filters`, `change`), so searches stay shareable and Back/Forward
restore them. Swap (⇄) also swaps the Buying and Paying lenses and biomes.

When a lens or biome hides every match, the empty result says so and offers
a way out: "4 matching trades outside Redstone · Show all" (it clears the
lenses and biomes).

### 6. Biomes: a second WHAT, by origin

Players gather and trade by place: a jungle trip, a pale garden, an ocean
monument. A biome collects what you get there, which typing can't (the
Jungle is logs, cocoa, bamboo, melons and vines), so it passes the bar of
section 2. A broad "nature" lens was left out; per-biome sets are narrow.

- `src/search/biomes.ts` defines 29 biomes, grouped overworld, caves,
  nether, end: Plains, Forest, Birch Forest, Dark Forest, Taiga,
  Cherry Grove, Pale Garden, Jungle, Bamboo Jungle, Savanna, Desert,
  Badlands, Swamp, Mangrove Swamp, Mushroom Fields, Snowy & Ice, Mountains,
  Beach & River, Ocean, Warm Ocean, Lush Caves, Dripstone Caves, Deep Dark,
  Nether Wastes, Crimson Forest, Warped Forest, Soul Sand Valley, Basalt
  Deltas and The End.
- A biome gets its own entry when the live data has trades for it that a
  broader one would bury. Warm Ocean (coral, tropical fish and their
  buckets, about 110 trades on 2026-11-28) sits inside Ocean, which keeps
  them too; Mountains (goat horns, emerald ore, calcite, powder snow) was
  split from the snowy biomes.
- **Only what you collect there**: blocks and plants that generate in the
  biome and drops (and buckets) of its typical mobs. Loot of a structure
  that only generates in that biome counts too: the desert pyramid's dune
  trim and sherds, the jungle temple's wild trim, the woodland mansion's
  vex trim (Dark Forest), shipwrecks, ocean monuments and ocean ruins,
  ancient cities (Deep Dark) and end cities. Structures found in many
  biomes (trial chambers, trail ruins, strongholds, outposts, nether
  bastions and fortresses) count for none. Things crafted from them don't
  count: planks, stripped logs, mud bricks, resin bricks, dyed or glazed
  terracotta. Generic mob drops found everywhere (beef, wool) are left out.
- Like lenses, biomes match on the vanilla item ID, may overlap (vines:
  Jungle and Swamp) and count a filled shulker box by its contents. A named
  currency is in no biome: LlamaCoin is not an Ocean item.
- **A separate dimension, not more lenses.** A field has one lens and one
  biome, and they intersect: Food + Ocean is fish, Gear + The End is elytra.
  Folding biomes into the lens list would have made that impossible and
  doubled the category grid.
- In the menu, a *Biomes ›* row opens "Browse by" in both fields,
  showing the picked biome. Its submenu lists the biomes by name in three
  columns, each with its result count (like the categories), and typing
  filters it. Typing three or more letters of a biome name in the field
  offers up to three biomes under "Browse by"; picking one clears the
  text, like a shop found by name. A biome picked from the submenu closes
  the menu, like a shop.
- The pill says "buying from Jungle" or "paying from Ocean" and reopens the
  Biomes submenu. Backspace removes a field's biome before its lens.
- The biome catalogue (IDs and names) is in the initial bundle, so
  URLs, pills and the menu work at once. The item lists
  (`src/search/biome-rules.ts`, ~1.6 kB gzip) load on demand (ADR-021):
  when the browser is idle after the first data load, when a field menu
  opens, or when the scope has a biome. Until then no item is in a biome;
  once they load, the search and the open menus run again.

### 7. Price change: a HOW that reads the price history

"What is getting cheaper right now?" is a question no other filter answers.
The price change filter keeps the offers at a pair's cheapest price
(`getPairPrice()`, the pair of the row arrows) when that price moved at least 3 % (`PRICE_TRENDS.FLAT_PCT`) in one
direction over a window: **dropped or rose**, over **the last hour, 24
hours or 7 days**. It follows the cheapest price, not the market median
(ADR-029 §5b): a dear shop closing is no drop, and a row's percentage is
true for that row, so dearer offers of the pair are left out. The changes come from the history Worker's `/trends`
(ADR-029), which sends all three windows; the trade details compute the same
24-hour and 7-day changes from the chart's points.

- One scope field, `priceChange: { direction, window } | undefined`
  (`src/search/price-change.ts`): six choices, one at a time, as a direction
  and window are one question ("dropped in the last 24 hours"). Combining it
  with the trade filters works as usual.
- In the Buying menu it is the last row under Filters, *Price change ›*
  (its detail shows the choice, e.g. "▼ 24 h"), opening a submenu
  (`quick-search/price-change-menu.ts`) with two headed groups, "Price
  dropped" and "Price rose", each listing the last hour, 24 hours and 7 days
  with their result counts (the current search without the price change,
  like the category counts). A two-step submenu fits the menu code and its
  keyboard and touch behaviour as it is (the shop list works the same way)
  and keeps the Filters section short; picking closes the menu like a shop.
  Picking the active choice clears it.
- The pill reads "Cheapest ▼ 24 h" (accessible name "Cheapest price dropped in the last
  24 hours"), reopens the submenu, and is the first pill Backspace removes
  in the Buying field. URL: `change=drop-24h` (`drop`/`rise`, `1h`/`24h`/`7d`).
- While it is on, the row arrows show the change over the chosen window, so
  the number in the row says why the row is listed; otherwise the last hour.
- Trends arrive after the first data load (a lazy chunk); a filter restored
  from the URL lists nothing until then and says "Loading price changes…"
  (no "Remove filter", which would drop the filter from a shared link). The
  search runs again when the trends arrive, or when the first `/trends`
  fetch fails or brings nothing (`trendStore.settled`). When the chosen
  window then has no trends the empty result explains why, by what is known:
  a history younger than the window says "24-hour price changes are
  available from tomorrow 06:00 · Remove filter" (below); a window the
  history covers but where nothing moved says "No price changes in the last
  24 hours"; with no history Worker, a failed fetch or a Worker that does
  not say when its history started: "No price changes recorded for this
  period yet". Each ends with "Remove filter".
- **Windows the history is too young for are greyed out.** Price recording
  starts when the Worker is deployed, so for a day (and a week) the 24-hour
  and 7-day windows have nothing to show, and an empty result looked like a
  bug. `/trends` therefore also sends `since`, the first snapshot of the
  current model (ADR-029 §5b). A window is available once `since` + its
  length ≤ `to` (`windowAvailableFrom()`, `src/search/price-window-availability.ts`;
  for the last hour that is a second snapshot). An unavailable row stays in
  the list but is dimmed, carries `aria-disabled="true"`, shows when it opens
  instead of a count — "from tomorrow 06:00", "from today 18:00", or "from 9
  Dec" two or more days out, in the user's time zone and locale
  (`formatAvailableFrom()`; "soon" when the time has passed but the snapshot
  has not) — and picking it does nothing, so the menu stays open. It stays
  in the keyboard order like any option (a disabled option should still be
  readable: the screen reader says "available from tomorrow 06:00"); skipping
  it would hide the reason. While the trends have not loaded, or from a Worker
  without `since`, nothing is greyed out (the history's age is unknown), so
  there is no flicker of wrong notes; the state is the trend store's `history`.

## Alternatives considered

- **A button per theme in the quick bar.** It doesn't scale past a few themes and
  mixes WHAT with HOW.
- **A Filters ▾ dropdown next to the fields.** A separate picker per dimension
  adds controls. The fields are already where users go, and the owner
  suggestion showed that picking scopes from the field works.
- **User-defined lenses or "add all to cart".** Left out on purpose. Lenses only
  filter; buying stays a per-trade decision.
- **Matching on display names.** It fails for renamed items and shulker contents.
  Item IDs are stable. The server currencies are the exception, because their
  name is what makes them currency.

## Consequences

- `quick-bar.ts` and `shop-chip.ts` are replaced by `scope-pills.ts`,
  `field-menu.ts` and the extended `autocomplete.ts`.
- Mouse users need two clicks for a filter (open the menu, tick); keyboard users
  keep the one-key Alt shortcuts.
- New filters are added to `TRADE_FILTERS` and appear in the menus without
  layout changes. New lenses are added to `LENSES` and `LENS_RULES`.
