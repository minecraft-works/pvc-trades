# ADR-060: UI State Through Redraws

## Status
**Implemented** - 2026-12. Found in a UI audit of the Trades view and the
dialogs (desktop and phone); builds on ADR-033 (lit-html rendering), ADR-036
(dialog shell) and ADR-058 (views).

## Context

Most of the page is drawn by lit-html templates, either into a fresh fragment
each time (`replaceContent()`) or diffed into what was drawn last time (lit's
`render()`). Dialogs redraw their rows after every action. The audit drove the
app with scripts and found the same kind of glitch in many places:

- **The keyboard focus fell back to the page.** A cart line's + or −, its
  remove button, the watchlist's ★, the cart's Dynamic/Static switch and the
  Opportunities cards' "+ Cart" all left `document.activeElement` on `<body>`
  after one press: the redraw replaced the focused button (or the card
  disabled it), so the next Tab started from the top of the page behind the
  modal. A few places had patched it on their own (the watchlist's bell
  focused itself again by a selector); most had not.
- Four cards (Bargains, Round trips, Chains, a map art picture's sale) each
  built their "+ Cart" by hand and marked it "✓ In cart" in three different
  ways (text written into lit's part, `disabled`, a redraw), with two looks.

## Decision

### 1. Every redraw keeps the focus

All templates reach the page through `rendering/render.ts`:
`replaceContent(container, template)` and `renderTemplate(template, container)`
(lit's `render()`; oxlint's `no-restricted-imports` allows importing it only
in render.ts). Both run the redraw through `keepingFocus(container, update)`
(`rendering/focus-keeper.ts`, a small chunk that the first redraw starts
loading: the first render needs none of it, and it stays out of the initial
bundle, ADR-021):

- Before the update it notes where the focused element sits in the container:
  the child index at each level, and which elements on the way were scrolled.
- After it, if the focus is lost (on `<body>`, or still on an element that
  went or was disabled) and nothing else took it, it follows the same indexes
  in the new content (a level with fewer children now: its last child, so
  removing the last row lands on the row above), scrolls the scrolled parts
  back, and focuses the element found, or the first control at or after it,
  or the last one before it, or the nearest focusable element around the
  container (a dialog's body), with `preventScroll`.
- It does nothing when the focus was outside the container, stayed where it
  was, or the update moved it on purpose.

So a dialog redraws its rows whole after an action and needs no focus code of
its own; the watchlist's bell lost its own refocusing. Arrow-key moves inside
a radio group still focus the checked radio themselves: that is a move, not a
redraw.

### 2. A done button keeps the focus

A control that has done its job and must not run again says so with
`aria-disabled="true"`, not `disabled`: a disabled button drops the focus
(the browser's focus fix-up), an `aria-disabled` one is still announced as
unavailable and keeps it. The cards' "+ Cart" is one stateless template,
`cartAddButtonTemplate()` (`rendering/cart-add-button.ts`): its host adds the
trades and draws the card again, where it reads "✓ In cart" in the deal
colour (`.cart-add[aria-disabled="true"]`, dialog.css).

## Consequences

- New rendering code gets the focus behaviour without doing anything; a
  direct `import { render } from 'lit-html'` fails lint.
- Positional matching assumes a redraw keeps the structure; where rows are
  reordered the focus goes to whatever row is at the old place, which is what
  a keyboard user expects after a removal, and still inside the dialog.
- Hosts of "+ Cart" redraw from the list they already computed (Bargains,
  Round trips) instead of computing it again, so the cards don't move.
- Guarded by `tests/dialog-focus.spec.ts` ("Dialog focus when an action
  redraws the dialog's rows": cart stepper and removal, watchlist) and the
  Bargains keyboard scenario.
