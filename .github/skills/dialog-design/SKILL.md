---
name: dialog-design
description: Use when creating or changing any modal or dialog in pvc-trades (anything opened with openDialog(), any <dialog class="app-dialog">, or its rows, controls, header or footer), so it follows the shared, touch-friendly dialog design.
---

# Dialog design

This skill and [ADR-036](../../../docs/adr/036-dialog-shell.md) (audit,
decisions, what is aligned) are the source of truth for dialogs; AGENTS.md
keeps only the rule that every modal follows them. The classes live in
`styles/dialog.css` and `styles/dialog-controls.css`. Every modal other than
the exceptions below is built from that shared shell and its patterns, so all
dialogs are one family; a dialog's own stylesheet only adds what is its own.

## Checklist

1. **Open** it with `openDialog()`; never `showModal()`. Popups contain
   their scroll; the page is locked while a modal is open (`html:has(dialog:modal)`
   in base.css, with any shown layer marked `data-locks-page`): a
   scrolling part other than `.dialog-body` gets `overscroll-behavior: contain`.
   Build its frame (header, tabs, panels) on the first opening and keep it;
   each opening draws the content again in place (`renderTemplate()`), so the
   dialog comes back on the tab and at the scroll it was left at, as the
   help, the cart and Opportunities do (ADR-066 §7). The content's handlers
   go in its templates (`@click`; a component on a field given to it as it first takes the focus),
   never `addEventListener` on a kept element at each drawing: they would
   pile up, one per opening.
2. **Frame**: `<dialog class="app-dialog">`. A list (rows that come and
   go: cart, bulk, flips, watchlist, rates) adds `.app-dialog--tall`, as
   does a long dialog whose tabs must not resize it (help): it gets the full
   height, the body scrolls and the header and footer stay fixed; a form or
   detail dialog stays content-sized. **One
   width, so the family looks alike**: every dialog is 900px on a desktop
   (`--dialog-width` on `.app-dialog`, set once in dialog.css: the help's two
   columns fit). Don't set a width of your own. A narrower screen, a phone
   too, gets its width less 20px
   (`min(--dialog-width, 100vw - 20px)` in dialog.css).
3. **Header**: one line. `.dialog-title` says what it is ("Buy in bulk");
   context goes in a muted `.dialog-subtitle` inside the title (same line:
   "Elytra Mending · Unb III"). Header actions
   before `.dialog-close` (Share; a switch such as the Flips alert's bell is
   an `.icon-button` with `aria-pressed`, its state in the tooltip, and a
   toast to confirm, never a line of text in the body). Then a scrolling
   `.dialog-body` with `tabindex="-1" autofocus`: it takes the focus on
   opening, not the ✕
   (a dialog that asks for a decision puts `autofocus` on its main button).
   A control that takes the focus on opening (the bulk planner's amount)
   comes before anything that can grow (chips, rows): focusing it never
   scrolls the body on opening.
   **Tabbed dialogs put their tabs on the header's line**, right after
   the title ("Shopping  Cart · Route  [Share] ✕", "Help  Table · Search ·
   Keys  ✕"): `.dialog-tabs` inside `.dialog-header`, the selected tab's
   underline on the header's border (dialog.css); a header action that
   would not fit on a phone shows only its icon (the cart's Share).
   **They use the shared tab slide + swipe**: `.dialog-tabs` of
   `.dialog-tab` (`role="tab"`, `aria-selected`, `aria-controls` to its
   `role="tabpanel"`), the dialog's own code selects them, and its lazy code
   calls `attachTabSlide({ tablist, host })` (`dialogs/tab-swipe.ts`, by
   `import()`: never in the initial chunk). The panel slides in from the
   tab's side (instant with reduced motion and in tests) and a touch swipe
   on the panels changes the tab. Fields and parts that scroll sideways
   never start a swipe; anything else that needs sideways drags gets
   `data-no-tab-swipe`.
4. **Rows**: `.dialog-rows` of `.dialog-row` = [`.dialog-row-lead` action]
   [`.dialog-row-main` with `.dialog-row-title` over a muted
   `.dialog-row-meta`] [`.dialog-row-figures`: `.dialog-row-figure` over a
   meta] [trailing control: stepper, button]. A row keeps its lines whatever its
   value (the rates' "1 per 72 Diamond" is one line, as an amount is), so a
   list holds still while it updates. Remove
   (`.icon-button--danger`), the watchlist's ★ or a route stop's collected
   toggle leads the row, never next to a +. A row or main part that is a
   button (pick a currency, show a shop on the map) is a
   `button.dialog-row` / `button.dialog-row-main`, as tall as the controls
   (touch height in dialog.css).
   **A trade line reads give → get (left to right); the get side is the
   stronger one**: `describeTradeLine()` (`trade-line.ts`) drawn by
   `tradeLineTemplate()` (`rendering/trade-line-view.ts`): the give side
   muted and regular, "→", the get side bold in the text colour, its
   enchantment badge after it, the shop muted after or under it
   ("8× Diamond block → **1728× Emerald block**" · Spring Cleaning).
   Every trade shown outside the trade table (cheaper cart, route stops and
   the copied route, navigation, map, Flips, share link texts) says what
   you hand over, "→", then what you get: `describeTradeLine()` /
   `formatTradeLine()` (`times` for a stop's totals) and
   `tradeLineTemplate()`. The trade table keeps its columns (# Item |
   # Cost: a search result sorted by item); texts that mirror the search
   fields (Buying ← Paying: recent-search pills, the results map title)
   follow the fields, not a trade; sentences and adverts keep the words
   players use ("Ann sells 1 Diamond for 9 Emerald", `trade-share.ts`).
   **A shopping line (cart, shared cart) puts the product left and the
   price right** (ADR-041): what you buy bold with its badge over the shop, the
   price (the give side, muted), then the stepper; in the cart the prices
   form one column and the totals sit under a rule in the same columns
   (one grid, `.cart-sheet`); on a phone the price goes on the line under
   the product.
5. **Controls**: one `.dialog-stepper` (`.dialog-stepper-button`,
   `.dialog-stepper-value` span or input), `.dialog-segmented` of
   `.dialog-segment` (`role="radio"`), `.dialog-chips` of `.dialog-chip`
   (they wrap; never an inner scrolling box), `.dialog-button`
   (`--primary`, `--danger`), `.icon-button`, `.dialog-input`. No fixed
   pixel sizes in a dialog's own CSS: they follow `--dialog-control` (32px)
   and `--dialog-control-small` (28px: icon buttons and steppers on rows),
   compact with a mouse and all 44px on `(pointer: coarse)`.
   A card's "+ Cart" is `cartAddButtonTemplate()` (`rendering/cart-add-button.ts`):
   its host adds and redraws, and it reads "✓ In cart". A control that is done
   is `aria-disabled`, not `disabled`, and a dialog redraws its rows whole
   after an action: `render.ts` keeps the focus (ADR-066).
6. **Footer**: `.dialog-footer`, left to right: [a destructive `--danger`
   action such as Clear Cart, or Cancel] [`.dialog-summary`:
   `.dialog-summary-label` muted over `.dialog-summary-total` bold]
   [`--primary` action, full width on a phone]. The summary keeps its lines
   whatever its values, as a row does: each part is one line (cut short,
   its full text in its `title`), and a part that may be empty is always
   drawn (an empty part keeps its line, dialog.css), so the footer never
   grows or shrinks while what it sums up changes (the bulk planner's
   detail line).
7. **Type and icons**: 0.85rem text, 0.75–0.8rem secondary; line icons from
   `icon()` (`rendering/icons.ts`) or `extraIcon()`, no emoji; colours from the `styles/base.css` tokens.
8. **Layers and lazy code**: the dialog's `styles/*.css` file is imported
   into the `dialogs` layer (from a later layer its rules beat the shared
   touch sizes; the watchlist's add button was 32px on a phone that way);
   code the first render doesn't need loads on demand.
9. **Tests**: a scenario or spec for moved controls.
   `tests/layout-dialog-family.spec.ts` checks that the list dialogs are
   tall, that leading actions start their rows, and, on a phone device
   (Playwright's coarse pointer needs `isMobile` with touch), that every
   dialog's controls are 44px; add a new dialog to its lists. Never sleep.
10. **Docs**: when a pattern changes, update this skill, ADR-036 and the
    list below in the same change (AGENTS.md only if the rule itself changes).

## Exceptions (all other modals are aligned)

- The Map Art viewer (`#map-art-dialog`) is a full-screen photo viewer:
  the picture as large as it fits on a dark stage, ‹ › and the arrow keys,
  the details in a panel beside it (under it on a phone); its controls are
  the shared ones.
- The map, navigation and results map dialogs keep their own round,
  full-map layout.
- Flips keeps its cards: each tells one trip, the profit and "+ Cart"
  first, then two numbered steps that are trade lines (give → get, the
  item named as in the table, then "at Shop"; no money column: the amounts
  are in the flow), which a
  single row cannot do; the same deal at several pairs of places is
  one card with a muted "×3" chip (ADR-044). No item title row and no
  explanatory text: the steps say it all. Its shop names, like the wiki
  links in Item Details, are text links inside the content, not 44px
  targets (WCAG 2.5.8's inline exception); every button is.
- The cheaper cart's review rows keep their grid (the item, what you get,
  over what you give now and suggested in a column, then the shops); its
  controls are shared.
- The cart's ITEMS / TOTAL COST lists stay in the body: they can be long,
  and the footer stays one compact line.
- The shared cart has no ✕: it asks for a decision, so Cancel is in its
  footer and its main button has the focus.