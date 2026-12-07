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

1. **Open** it with `openDialog()`; never `showModal()`.
2. **Frame**: `<dialog class="app-dialog">` with `--dialog-width` in its own
   stylesheet. A list (rows that come and go) adds `.app-dialog--tall`;
   a form or detail dialog stays content-sized.
3. **Header**: one line. `.dialog-title` says what it is; context goes in a
   muted `.dialog-subtitle` inside the title (same line). Header actions
   before `.dialog-close`. The `.dialog-body` has `tabindex="-1" autofocus`.
4. **Rows**: `.dialog-row` = [`.dialog-row-lead`] [`.dialog-row-main` with
   `.dialog-row-title` + `.dialog-row-meta`] [`.dialog-row-figures`]
   [trailing control]. Remove (`.icon-button--danger`) or ★ leads the row.
5. **Controls**: `.dialog-stepper`, `.dialog-segmented`/`.dialog-segment`,
   `.dialog-chips`/`.dialog-chip` (they wrap; never a scrolling box),
   `.dialog-button` (`--primary`, `--danger`), `.icon-button`,
   `.dialog-input`. No fixed pixel sizes: they follow `--dialog-control`
   and `--dialog-control-small` (44px on `(pointer: coarse)`).
6. **Footer**: `.dialog-footer` = [`--danger` action] [`.dialog-summary`:
   `.dialog-summary-label` over `.dialog-summary-total`] [`--primary`
   action, full width on a phone].
7. **Type and icons**: 0.85rem text, 0.75–0.8rem secondary; line icons from
   `icon()`/`extraIcon()`, no emoji; colours from the `styles/base.css` tokens.
8. **Layers and lazy code**: CSS goes in the dialog's `styles/*.css` file in
   its cascade layer (a later layer beats the shared sizes, so don't restate
   them there); code the first render doesn't need loads on demand.
9. **Tests**: a scenario or spec for moved controls; the list dialogs are
   checked in `tests/layout-dialog-family.spec.ts`. Never sleep.
10. **Docs**: when a pattern changes, update AGENTS.md, ADR-036 and the
    list below in the same change.

## Modals not aligned yet

- Exchange rates: `.app-dialog--tall`; `.calc-segments` → `.dialog-segmented`;
  rows to the anatomy.
- Watchlist: `.app-dialog--tall`; the add row's fixed 32px button
  (`favorites.css`, overlays layer); the alerts bar as a footer.
- Flips: the cards stay, but "+ Cart" and the alert toggle as `.dialog-button`.
- Shared cart (import): rows to the anatomy (quantity as a figure); actions
  into a `.dialog-footer`.
- Cheaper cart panel (inside the cart): its fixed 44px controls → tokens.
- Item details, help: a subtitle where it helps; check the touch sizes.
- Route tab: the timeline rows and the player name box.
- The map, navigation and results map dialogs keep their own round layout.
