# ADR-036: Shared Dialog Shell

## Status
**Implemented** - 2026-12

## Context

Each dialog (exchange rates, watchlist, cart, shared cart, item details,
privacy) had grown its own frame, header, close button, tabs and type sizes.
The cart used filled pill tabs and the exchange rates underlined ones; one
title was blue, others had an emoji; the close ✕ was a text glyph in four sizes;
the watchlist's actions were colour emoji (🔔 🗑️ ✏️ 💾) among the monochrome
icons of the rest of the app; and the text was larger than in the trade table,
which is the part of the app that reads well. On a phone the cart stacked each
trade's controls under a divider, doubling its height.

`openDialog()` gave the focus to the first control, usually the ✕ or the
cart's Share button, which Chrome then drew with a focus ring on opening: a
highlighted button that looked like a bug and depended on the dialog.

## Decision

- **One shell** in `styles/dialog.css` (layer `dialogs`): `.app-dialog` (frame,
  backdrop, width from `--dialog-width`, anchored 8dvh from the top so a
  changing height never moves its top edge, height up to 84dvh), `.dialog-header`
  with `.dialog-title` and `.dialog-close`, `.dialog-tabs`/`.dialog-tab`
  (underlined, selected by `aria-selected`), a scrolling `.dialog-body`,
  `.dialog-footer` (hidden while all its buttons are), `.dialog-rows` and
  `.dialog-row` (dark strips 2px apart, like the trade rows), `.dialog-button`
  with `--primary` and `--danger`, `.icon-button`, `.dialog-input`,
  `.dialog-section-title` and `.dialog-hint`. A dialog's own stylesheet only
  styles its content.
- **Type** follows the trade table: 0.85rem body, 0.75–0.8rem secondary text,
  0.95rem titles in the text colour, small capitals for section titles.
- **Icons**: `icon()` (`src/rendering/icons.ts`) draws line icons in the text
  colour, in the style of the search fields' ✕. No emoji on controls or titles.
  The watchlist's ★ stops watching an item, as on the trade rows.
- **Initial focus**: the `.dialog-body` has `tabindex="-1" autofocus`, so it
  takes the focus on opening (the arrow and page keys scroll it, Tab goes on
  to its first control) and no button lights up. A dialog that asks for a
  decision (the shared cart) still puts `autofocus` on its main button.
- The map and navigation dialogs keep their own round, full-map layout.

## Consequences

- A new dialog is mostly markup; AGENTS.md lists the classes.
- Changing the look of all dialogs is one file.
- The focus test checks that the cart dialog's body has the focus.
