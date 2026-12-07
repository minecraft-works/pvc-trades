# ADR-036: Shared Dialog Shell and Patterns

## Status
**Implemented** - 2026-12; extended with the shared patterns (one family) 2026-12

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

The shell fixed the frame, but the content kept drifting. The redesigned
Buy in bulk dialog (ADR-041) was liked for being touch friendly, yet the
product owner found it "not in line with" the Shopping Cart and Flips, and
asked for one shared, touch-friendly design that every modal follows.

### Audit (2026-12, before the patterns)

| Dialog | Header | Height | Rows | Controls | Footer |
|--------|--------|--------|------|----------|--------|
| Cart, Cart tab (600px) | "Shopping Cart", Share, ✕; tabs | content-sized, up to 84dvh | text (name, badge, ← cost, shop) wrapping on one line; 24px − qty + ; divider; **bin at the end** | 24px bordered square buttons | Clear Cart (danger) left; ITEMS / TOTAL COST boxes in the body |
| Cart, Route tab | same | same | player name box; timeline rows (dot, stop, overworld and Nether coordinates) | 26px Chat / Coordinates buttons | Start Navigation (primary) right |
| Buy / Sell in bulk (440px) | two lines: muted "Buy in bulk" over the item and its enchantments | content-sized | shop button (name over owner), cost over "n × price" right | 44px stepper and segmented control everywhere (also with a mouse); 34px chips in a box of two rows that scrolled | muted count over bold total left, 44px "Add to cart" right, full width on a phone |
| Flips (460px) | "Flips", ✕ | fills the height only because its list is long | cards: item and profit, BUY / SELL grid, meta and "+ Cart" | 26px "+ Cart", alert toggle button | none |
| Exchange rates (460px) | "Exchange Rates", ✕ | content-sized | 44px rows: name, big value | 48px fields, 40px pill segmented control | none |
| Watchlist (400px) | "Watchlist", ✕ | content-sized, anchored at the top so deleting rows shrinks it downwards | **★ leads** (stops watching), name, bell and pencil at the end | 28px icon buttons, 32px add button | alerts note and notification switch |
| Help (900px) | "Help", ✕; tabs | fixed min(84dvh, 620px) | sample grids | tabs | none |
| Item details (400px) | "Item Details", ✕ | content-sized | sections, not rows | none | none |
| Shared cart (520px) | "Shared Cart", no ✕ (a decision) | content-sized | info and "×qty" | Import / Replace, Add, Cancel in the body, right-aligned | none |
| Shop map, navigation, results map | own round layout, floating title pill and ✕ | own | — | — | — |

Differences that made them read as different apps: two header conventions
(a single title, the bulk dialog's two-line block); three heights (content,
fixed, full); remove at the end of a cart line but the ★ at the start of a
watchlist row; four stepper and segmented sizes (24, 40, 44, 48px) chosen
per dialog, none following the pointer; chips in an inner scrolling box;
primary actions in the footer (bulk, route) or in the body (shared cart);
rows at 0.8rem (cart, flips) or 0.85rem (bulk, watchlist).

## Decision

- **One shell** in `styles/dialog.css` (layer `dialogs`): `.app-dialog` (frame,
  backdrop, width from `--dialog-width`, anchored 8dvh from the top so a
  changing height never moves its top edge, height up to
  `--dialog-max-height`, min(84dvh, 760px)), `.dialog-header`
  with `.dialog-title` and `.dialog-close`, `.dialog-tabs`/`.dialog-tab`
  (underlined, selected by `aria-selected`), a scrolling `.dialog-body`,
  `.dialog-footer` (hidden while all its buttons are), `.dialog-rows` and
  `.dialog-row` (dark strips 2px apart, like the trade rows), `.dialog-button`
  with `--primary` and `--danger`, `.icon-button`, `.dialog-input`,
  `.dialog-section-title` and `.dialog-hint`. A dialog's own stylesheet only
  styles its content.
- **Header**: one line. `.dialog-title` says what the dialog is ("Buy in
  bulk"); what it is about goes in a muted `.dialog-subtitle` inside the
  title, on the same line ("Elytra Mending · Unb III"), cut off with an
  ellipsis (the full text is the title's tooltip and accessible name). No
  two-line title blocks. Header actions (Share) sit before the ✕.
- **Height**: a list dialog (cart, bulk, flips; watchlist and rates next)
  adds `.app-dialog--tall` and always takes the full height, like Flips:
  the body scrolls between a fixed header and footer, and the dialog does
  not resize as rows come and go. Form and detail dialogs stay
  content-sized.
- **Touch sizes follow the pointer**: `--dialog-control` (32px) sizes
  buttons, the ✕, steppers, segments, chips and fields;
  `--dialog-control-small` (28px) icon buttons and the steppers on rows.
  Both are 44px on `(pointer: coarse)`, where fields also get 16px text (iOS
  zoom). A desktop stays as compact as the trade table, a phone gets 44px
  targets, and no dialog sets its own control sizes.
- **Controls** (`styles/dialog-controls.css`, layer `dialogs`): one stepper
  (`.dialog-stepper`: `.dialog-stepper-button` − and + with line icons,
  `.dialog-stepper-value` a number or a field), one segmented control
  (`.dialog-segmented` of `.dialog-segment`, a radio group, as tall as the
  stepper so they share a row) and chips (`.dialog-chips` of `.dialog-chip`
  with `-name`, `-badge`, `-count`) that **wrap** onto as many lines as they
  need: the body scrolls, never a box of chips.
- **Row anatomy**: [`.dialog-row-lead` action] [`.dialog-row-main`:
  `.dialog-row-title` over a muted `.dialog-row-meta`]
  [`.dialog-row-figures`: `.dialog-row-figure` over a meta] [trailing
  control]. The row's own destructive action (remove, `.icon-button--danger`)
  or the watchlist's ★ **leads** it: the watchlist already did, and at the
  front it is far from the stepper's +, so a slip never removes a line
  (removing still has its Undo toast).
- **Footer**: left to right, a destructive action (`--danger`, Clear Cart),
  the summary (`.dialog-summary`: a muted `.dialog-summary-label` over the
  bold `.dialog-summary-total`, an optional `.dialog-summary-detail`) and the
  primary action (`--primary`), which takes the whole width on a phone.
- **Type** follows the trade table: 0.85rem body and row titles,
  0.75–0.8rem secondary text, 0.95rem titles in the text colour, small
  capitals for section titles.
- **Icons**: `icon()` (`src/rendering/icons.ts`) draws line icons in the text
  colour, in the style of the search fields' ✕. No emoji on controls or titles.
  The watchlist's ★ stops watching an item, as on the trade rows. The
  stepper's − and + are in `icons.ts` because the cart (initial chunk) uses
  them.
- **Initial focus**: the `.dialog-body` has `tabindex="-1" autofocus`, so it
  takes the focus on opening (the arrow and page keys scroll it, Tab goes on
  to its first control) and no button lights up. A dialog that asks for a
  decision (the shared cart) still puts `autofocus` on its main button.
- The map and navigation dialogs keep their own round, full-map layout.
- The rule lives in AGENTS.md; `.github/skills/dialog-design/SKILL.md` is
  the checklist for creating or changing a modal and lists the modals not
  aligned yet. No lit helpers: the markup of each pattern is a few lines,
  and a shared helper would have to sit in the initial chunk for the cart.

### Applied so far

- **Buy / Sell in bulk**: tall; "Buy in bulk" with the item as subtitle;
  item chips wrap; shared stepper and segmented control; rows in the
  anatomy (shop button as the main part, cost as figures); shared footer
  summary and primary button; 460px like Flips.
- **Cart tab**: tall; 480px; remove leads each line; the line's title
  (amount, name, enchantments) over its meta (← cost · shop); the shared
  stepper (− disabled at 0). The ITEMS / TOTAL COST boxes stay in the body:
  they are lists that can be long, and the footer has to stay one compact
  line (Clear Cart left, Start Navigation right on the Route tab).
- **Route tab**: shared header, footer and 44px copy buttons on touch; its
  timeline keeps its own rows.
- **Flips**: `.app-dialog--tall` (unchanged look, the reference).
- **Watchlist**: its ★ is marked `.dialog-row-lead`.

### Not aligned yet

Exchange rates (tall; `.calc-segments` to `.dialog-segmented`; rows to the
anatomy), watchlist (tall; the add row's 32px button in `favorites.css`
beats the touch size from a later layer; alerts bar as footer), flips
(cards; "+ Cart" and the alert toggle to `.dialog-button` sizes), shared
cart (rows to the anatomy with the quantity as figure; actions into the
footer), cheaper cart panel (its fixed 44px controls to the tokens), item
details and help (header subtitle where useful; check touch sizes).

## Consequences

- A new dialog is mostly markup; AGENTS.md lists the classes and the
  skill the checklist.
- Changing the look of all dialogs is one or two files.
- With a mouse the cart's stepper is 28px and the bulk stepper 32px; on a
  touch screen everything is 44px, so a phone's cart lines are a little
  taller than before (two lines of text beside a 44px stepper).
- The focus test checks that the cart dialog's body has the focus;
  `tests/layout-dialog-family.spec.ts` checks that the list dialogs share
  the full height and that the cart's remove leads its line where the
  watchlist's ★ does; the bulk scenarios check that the item chips wrap
  rather than scroll.