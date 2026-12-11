---
name: dialog-design
description: Use when creating or changing any modal or dialog in pvc-trades (anything opened with openDialog(), any <dialog class="app-dialog">, or its rows, controls, header or footer), so it follows the shared, touch-friendly dialog design.
---

# Dialog design

The source of truth is the dialog rule in [AGENTS.md](../../../AGENTS.md)
("Build every modal…") and [ADR-036](../../../docs/adr/036-dialog-shell.md)
(audit, decisions, what is aligned). The classes live in
`styles/dialog.css` and `styles/dialog-controls.css`. Read those; this is
the checklist.

## Checklist

1. **Open** it with `openDialog()`; never `showModal()`. Popups contain
   their scroll; the page is locked while a modal is open (dialog.css): a
   scrolling part other than `.dialog-body` gets `overscroll-behavior: contain`.
2. **Frame**: `<dialog class="app-dialog">`. A list (rows that come and
   go) adds `.app-dialog--tall`, as does a long dialog whose tabs must not
   resize it (help); a form or detail dialog stays content-sized. **One
   width, so the family looks alike**: every dialog is 900px on a desktop
   (`--dialog-width` on `.app-dialog`: the help's two columns fit). Don't
   set a width of your own. A narrower screen, a phone too, gets its width
   (`min(--dialog-width, 100vw - 20px)` in dialog.css).
3. **Header**: one line. `.dialog-title` says what it is; context goes in a
   muted `.dialog-subtitle` inside the title (same line). Header actions
   before `.dialog-close` (Share; a switch such as the Flips alert's bell is
   an `.icon-button` with `aria-pressed`, its state in the tooltip, and a
   toast to confirm, never a line of text in the body). The `.dialog-body` has `tabindex="-1" autofocus`
   (a dialog that asks for a decision puts `autofocus` on its main button).
   **Tabbed dialogs put their tabs on the header's line**, right after
   the title ("Shopping  Cart · Route  [Share] ✕", "Help  Table · Search ·
   Keys  ✕"): `.dialog-tabs` inside `.dialog-header`, the selected tab's
   underline on the header's border (dialog.css); a header action that
   would not fit on a phone shows only its icon (the cart's Share).
   **They use the shared tab slide + swipe**: `.dialog-tabs` of
   `.dialog-tab` (`role="tab"`, `aria-selected`, `aria-controls`), the
   dialog's own code selects them, and its lazy code calls
   `attachTabSlide({ tablist, host })` (`dialogs/tab-swipe.ts`, by
   `import()`). Fields and parts that scroll sideways never start a swipe;
   anything else that needs sideways drags gets `data-no-tab-swipe`.
4. **Rows**: `.dialog-row` = [`.dialog-row-lead`] [`.dialog-row-main` with
   `.dialog-row-title` + `.dialog-row-meta`] [`.dialog-row-figures`]
   [trailing control]. Remove (`.icon-button--danger`), ★ or a stop's
   collected toggle leads the row. A tappable row or main part is a
   `button.dialog-row` / `button.dialog-row-main` (touch height in dialog.css).
   **A trade line reads give → get (left to right); the get side is the
   stronger one**: `describeTradeLine()` (`trade-line.ts`) drawn by
   `tradeLineTemplate()` (`rendering/trade-line-view.ts`): the give side
   muted and regular, "→", the get side bold in the text colour, its
   enchantment badge after it, the shop muted after or under it
   ("8× Diamond block → **1728× Emerald block**" · Spring Cleaning).
   **A shopping line (cart, shared cart) puts the product left and the
   price right**: what you buy bold with its badge over the shop, the
   price (the give side, muted), then the stepper; in the cart the prices
   form one column and the totals sit under a rule in the same columns
   (one grid, `.cart-sheet`); on a phone the price goes on the line under
   the product.
5. **Controls**: `.dialog-stepper`, `.dialog-segmented`/`.dialog-segment`,
   `.dialog-chips`/`.dialog-chip` (they wrap; never a scrolling box),
   `.dialog-button` (`--primary`, `--danger`), `.icon-button`,
   `.dialog-input`. No fixed pixel sizes: they follow `--dialog-control`
   and `--dialog-control-small` (44px on `(pointer: coarse)`).
6. **Footer**: `.dialog-footer` = [`--danger` action or Cancel] [`.dialog-summary`:
   `.dialog-summary-label` over `.dialog-summary-total`] [`--primary`
   action, full width on a phone].
7. **Type and icons**: 0.85rem text, 0.75–0.8rem secondary; line icons from
   `icon()`/`extraIcon()`, no emoji; colours from the `styles/base.css` tokens.
8. **Layers and lazy code**: the dialog's `styles/*.css` file is imported
   into the `dialogs` layer (from a later layer its rules beat the shared
   touch sizes; the watchlist's add button was 32px on a phone that way);
   code the first render doesn't need loads on demand.
9. **Tests**: a scenario or spec for moved controls.
   `tests/layout-dialog-family.spec.ts` checks that the list dialogs are
   tall, that leading actions start their rows, and, on a phone device
   (Playwright's coarse pointer needs `isMobile` with touch), that every
   dialog's controls are 44px; add a new dialog to its lists. Never sleep.
10. **Docs**: when a pattern changes, update AGENTS.md, ADR-036 and the
    list below in the same change.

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