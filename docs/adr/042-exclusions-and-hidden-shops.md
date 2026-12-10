# ADR-042: Exclusions and Hidden Shops

## Status
**Implemented** - 2026-12

## Context

Search only narrows towards what a player wants. Saying what they don't want
was impossible: `sword` lists netherite swords nobody can afford, the Map Art
category drowns a browse of everything cheap, and a player who was scammed
by a shop, or doesn't trust an owner, sees their offers at the top of every
search, again and again.

## Decision

### 1. `-term` in the search fields

A term with a leading `-` leaves out the trades it matches: `sword -netherite`,
`-"map art"`. `splitExclusions()` (`search/exclusion.ts`, pure) splits a
field's text into what to find and what to leave out; `createTradeFilter()`
matches every excluded term exactly as the field matches a search, so Buying
excludes by the received item (its name, label, lore facts and a shulker
box's contents) and Paying by the cost items, and a quoted term matches whole
names. A field of only exclusions keeps everything else. A lone `-` (an
exclusion still being typed), empty quotes and a `-` inside a word (`x-ray`)
exclude nothing. The text stays in the URL as typed, like any search;
highlighting uses only the included terms.

### 2. Excluded categories are a WHAT scope

The scope (ADR-023) gets `excludedLenses`: categories whose received items are
left out of Buying (`?notlens=mapart,food`). They are ticked in place under
*Exclude categories ›* in the Buying menu's "Browse by" (a tile grid like the
categories, each with the number of results it holds), and each shows as a
"not Map Art" pill whose ✕ includes it again and whose body reopens the list.
Backspace in an empty Buying field removes them after the shop filter, as
their pills sit after the Buying lens and biome. Excluding the category
Buying is limited to clears that lens, and picking an excluded category
includes it again: the two together would show nothing. Only Buying offers
them, like the trade filters: leaving out what a trade costs is rarely
wanted, and `-term` in Paying covers it.

Alternatives were a Shift+click on a category tile (not discoverable, not on
touch) and a three-state tile (include → exclude → off), which changes what a
click on a picked category has always done. The submenu reuses the menu's
existing patterns and is reachable by keyboard.

### 3. Hidden shops and owners are a personal view

The row menu offers *Hide this shop* (by its place, which also covers shops
without a name) and *Hide all shops of <owner>* (*Hide all admin shops* for
the admin owner) when the trades it acts on share the shop or the owner.
`hiddenShopsStore` (`stores/hidden-shops-store.ts`, ADR-005) keeps them in
localStorage (`shop-trades-hidden-shops`); hiding shows a toast with Undo.

- The search leaves hidden trades out of the results and of every menu
  count (`createSearchMatcher`), so the New, Deals and Best per item views
  follow. Picking a hidden shop or owner in the shop filter shows its trades:
  an explicit pick wins.
- The watchlist price alerts and the Flips dialog leave hidden trades out too
  (`findCheapestOffers(trades, favorites, isHidden)`, `findFlips(trades, { isHidden })`): a
  hidden shop's price never alerts and is never a flip leg. The alerts wait
  for the store when something was hidden (`whenHiddenShopsKnown()`), so a
  check right after startup can't alert on a hidden shop.
- Other features ask `isHiddenTrade(trade)` (`app/hidden-shops-setup.ts`),
  or `whenHiddenShopsKnown()` for work that must not run before the store is
  read; pure code takes such a predicate, built with
  `createHiddenShopMatcher()` (`search/hidden-shops.ts`) in tests. The bulk
  buy planner (ADR-041) takes it as `planBulkPurchase(…, { isHidden })` and
  the cheaper cart as `findCheaperCart({ isExcluded })`; both wait for
  `whenHiddenShopsKnown()` before their first plan, so a hidden shop is
  never suggested.
- The cart and the route keep what the player added: hiding is about what
  the app suggests, not about a choice already made.
- It is not part of the scope and not in the URL: it is this player's
  preference, not something a shared link should carry.
- The shop data worker never sees it: medians, the price graph and the
  Deal % stay the market's, the same for everyone (ADR-032, ADR-037).
- The store loads after the page may have shown the shop data; once loaded
  it tells the search (and the menu) to run again, only after it can answer.
- Once something is hidden, the Buying menu lists *Hidden shops & owners ›*
  under "Browse by"; picking one shows it again (with Undo). When nothing is
  found but hidden shops hold matching trades, the empty results say so and
  open that list.

## Consequences

- The initial bundle carries the `-term` parsing, the scope field and a small
  loader (`app/hidden-shops-setup.ts`, about 0.9 kB brotli in all): the store
  (`hiddenShopsStore`) loads at startup only when something is hidden, or
  when a shop is first hidden; until then nothing is. The menu rows
  (`exclude-menu.ts`), the row menu's Hide items, what hiding records and the
  names (`search/hide-shop.ts`) and the Undo toasts (`app/hidden-shops.ts`)
  load on demand too (ADR-021).
- `SearchScope` has one more field; code that builds a scope starts from
  `EMPTY_SCOPE`.
- A hidden shop's prices still count in the medians, the price history and
  the Deal %, the same for every player.
- Hidden shops live on one device; a player on two devices hides them twice.
