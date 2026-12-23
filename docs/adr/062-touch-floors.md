# ADR-062: Touch Floors, Sized by the Pointer

## Status
**Implemented** - 2026-12. Extends the touch sizes of the dialog shell
(ADR-036) to the whole page; the floors sit in the first cascade layer
(ADR-033).

## Context

The app is used on phones upright and on their side, and on tablets. What
touch needs was decided in two different ways, and each failed somewhere:

- **By the window's width.** The invisible extensions that made the search's
  small buttons (help, sync, rates, opportunities, watchlist, cart, swap, the
  fields' bulk and ✕) a finger's height lived in `mobile.css`, under
  `width <= 600px`. A phone on its side (844 × 390) or a tablet (820 × 1180)
  is wider, so there the same 30 px buttons had no extension at all, while a
  narrow desktop window got extensions it doesn't need. A touch screen is a
  matter of the pointer, not of the width. The same went for the dimmed page
  behind an open field menu, which tells a finger that a tap there only
  closes the menu: a tablet showed the bar that closes it, but no dimming.
- **One component at a time.** iOS zooms the page in when a field whose text
  is under 16 px takes the focus, and doesn't zoom back out: the page is then
  wider than the screen. The dialog fields (`.dialog-input`) and the
  stepper's field each had their own 16 px rule on `(pointer: coarse)`; the
  two search fields, the most used fields of the app, had none (13.6 px on a
  phone, `mobile.css`), nor had the cart's share link. Every new field was one
  more place to remember.
- The extensions reached into whatever was around them: on a phone the
  actions' extensions covered the bottom of the swap and field buttons' own,
  so a touch there went to the button below.
- iOS Safari zooms on a double tap. Tapping a stepper's + twice quickly, or
  two rows' + one after the other, zoomed the page instead of pressing twice;
  only the map art arrangement had opted out (`touch-action: manipulation`).

## Decision

1. **Text fields have a floor, in `base.css`.** On `(pointer: coarse)` every
   text-entry `input`, `textarea` and `select` is `max(16px, 1rem)`, as an
   `!important` declaration in the first layer: in the cascade an important
   declaration of an earlier layer beats every later layer, important or not,
   and inline styles, so no component's size (a phone's 0.85 rem search fields)
   can lower it. It is the same mechanism as the reduced-motion rule above it:
   a guarantee about the device, not a style of a component. The two per-class
   16 px rules went.
2. **`--touch-target` (44 px) is the size a finger hits**, in `base.css`. The
   dialog shell's `--dialog-control` and `--dialog-control-small` become it on
   `(pointer: coarse)`.
3. **A small control opts into touch reach with the class `.touch-reach`.** On
   `(pointer: coarse)`, at any width, its `::after` extends it to
   `--touch-target` tall (`min(0px, (100% - var(--touch-target)) / 2)`: a
   control already as tall keeps its size), without changing what is drawn or
   the layout. Sideways it reaches `--touch-reach-x`, none by default; its
   container sets it to half the gap between its controls (the search actions:
   `calc(var(--actions-gap) / 2)`).
4. **Reaching controls leave each other room.** A reach only goes into free
   space, so the layout keeps the middles of two rows of reaching controls a
   `--touch-target` apart on a touch screen: the search's row under the
   fields drops by `--meta-gap` (from the field's height, the pill's and the
   target), and a list of reaching buttons (the Map view's shop card) has rows
   `--touch-target` tall.
5. **Controls are `touch-action: manipulation`**, in `base.css`: buttons,
   links, fields, labels, tabs, options and rows. A quick second tap is a
   second press; pinching and panning still work. It is a normal declaration
   in the first layer, so a component that needs less (a map: `none`; tab
   panels: `pan-y pinch-zoom`) still sets its own, and the browser intersects
   them.
6. **What covers the page locks it, like a modal.** The modal lock
   (`html:has(dialog:modal)`, ADR-036) moved to `base.css` and also holds
   while a layer marked `data-locks-page` shows. The field menus' backdrop
   carries it: on a phone it dims the page and a tap on it only closes the
   menu, but a swipe on it scrolled the trades, and the search card with the
   menu hanging from it, away (on a desktop the wheel did the same).
7. **A control with no free space beside it is a finger wide by itself.**
   A reach only goes into free space, and some small controls have none
   sideways: a pill's ✕ sits against the pill's own button (a filter's) or
   inside the pill that is pressed (a recent search's), a trade row's ★ and +
   against the row's other cells, which open the row. They were 20 to 24 px
   wide. On `(pointer: coarse)`:
   - a pill's ✕ is drawn `--touch-target` wide (the pill grows sideways,
     never taller) and reaches its height (`.touch-reach`); the lines of
     pills are a `--touch-target` apart (`--pill-line`, search.css), so the
     reaches of two lines never meet;
   - a row's ★ and + reach sideways into the page's gutter beside the table
     (`--page-gutter`, the body's padding) by the new one-sided
     `--touch-reach-left` / `--touch-reach-right`, and their columns grow by
     what the gutter lacks (`max(drawn, --touch-target - --page-gutter)`):
     34 px on a phone, the names giving up 22 px;
   - the trade rows are a `--touch-target` tall. This one was unavoidable:
     the rows lie one against the other, so a ★ or + only gets a finger's
     height from its own row. A phone shows about 14 rows instead of 20.

## Consequences

- A phone on its side and a tablet get the same touch targets as a phone
  upright; a desktop with a mouse stays as compact as before, whatever its
  width.
- On a touch screen the search card is 5 px taller (the row under the fields),
  and the Map view's shop card lists its trades 44 px apart.
- A new field needs nothing; a new small control adds `touch-reach` and, in a
  row of them, `--touch-reach-x`. A new component that sets its own font size
  on a field cannot bring the iOS zoom back.
- `tests/layout-touch.spec.ts` checks, on a touch phone, a phone on its side
  and a tablet, that every field (one added with an 11 px inline style too) is
  16 px at least, that a touch just inside a finger's height above and
  below each reaching control lands on that control and no other, that a
  row's ★ and +, a filter's ✕ and a recent search's ✕ are found by a touch
  over a finger's width and height, and that
  no shown control (a dialog's too) is left to double-tap zoom.
