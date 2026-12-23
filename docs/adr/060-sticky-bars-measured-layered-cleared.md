# ADR-060: Sticky Bars: Measured, Layered, Cleared by the Content

## Status
**Implemented** - 2026-12. Amends the top bar of ADR-058 §6 (the search, a
gallery's bar and its group titles following the scroll).

## Context

The search (with the view tabs), a gallery's bar (filter, sizes) and the
gallery's group titles stick at the window's top while they show
(`rendering/top-bar-view.ts`, `styles/dialog-controls.css`). Several glitches
had one cause each in how those sticky bars were built:

1. **The first group's line jumped.** On a wide screen the first group's
   divider rises into the gallery's bar at rest (a negative margin), but its
   sticky `top` while the search shows was the bar's foot: once the page had
   been scrolled and the search came back, the line stood under the bar
   instead of in it, over the first row of photos, even back at the page's
   top. The place at rest and the place stuck came from two rules that did
   not know of each other.
2. **The stuck bar's background was a state.** The bar painted the page's
   background only once "stuck past its own place" (`data-gallery-bar-stuck`,
   measured with `getBoundingClientRect()` in every scrolled frame), since a
   background on the bar would hide the line standing in it. The flag went
   stale when a view showed before its bar was drawn, and on the Trades view.
3. **The heights were measured per scrolled frame**, and not when a gallery's
   bar was first drawn or wrapped: until the next scroll the stylesheets used
   old or missing heights.
4. **The focus scrolled the page under the bars.** `html { scroll-padding-top:
   160px }` declared the window's top 160 px covered. That was too little for
   a gallery (search + bar + a stuck title, about 230 px on a desktop: a photo
   the focus went back to stood half under the bar), and it counted the bars'
   own controls as covered: focusing a view tab, the gallery's filter or a
   size (also from code, `focusChosen()`, the tabs' arrow keys) scrolled the
   page by a few hundred pixels, and a view came back from another one
   hundreds of pixels higher than it was left, each time.
5. **On a phone the first line sat 4 px lower at rest than stuck**: Art gave
   its first divider a top margin of its own, which the sticky place (the
   bar's foot) does not have; Collectables spaces its groups between them.
6. **A scroll the page made itself tucked the bar away.** The bar followed
   every scroll delta. Choosing L after S in the stuck bar grows the photos;
   the browser keeps the reader's place by scrolling a long way down (scroll
   anchoring), and the bar the finger had just pressed vanished.

## Decision

1. **A divider that rises into the bar rises by a variable, and its sticky
   place follows it.** The first divider sets `--view-divider-rise` (its
   height and the bar's gap) and its margin is minus that; every divider's
   `top` while the search shows is the bar's foot minus `--view-divider-rise`
   (0 for the others). At rest and stuck it stands in the same place: in the
   bar, between the filter and the sizes, scrolled or not.
2. **The bar's background is a layer, not a state.** The gallery's view draws
   a `::before` with the bar's box (`--gallery-bar-height`, a negative margin
   so it takes no room), sticky with the same `top` and transition as the bar,
   always on the page's background, at `z-index: 1`: over the rows, under the
   titles (later in the tree) and under the bar (`z-index: 2`, transparent).
   A divider standing in the bar shows through the bar's free middle; the rows
   never show between its controls. `data-gallery-bar-stuck` is gone.
3. **Heights are measured when they change**, by a `ResizeObserver` on the
   search, the views' panels (a panel resizes as it shows and as its bar is
   drawn) and each gallery bar once seen; never per scrolled frame. The scroll
   only sets `data-top-bar`.
4. **What scrolls under the bars clears them by its own `scroll-margin-top`;
   the window has no `scroll-padding-top`.** `--page-clearance` (search.css:
   where the search shows, its measured height, a small gap) is the margin of
   everything in `main` and the views' panels; a gallery adds its bar and one
   divider (`--view-divider-height`, every divider's fixed height). The bars'
   own controls have no margin: they are in sight, so the browser never
   scrolls to them.
5. **A gallery's groups are spaced between them** (`.x-group + .x-group`),
   never above the first: a title's place under the bar at rest is the place
   it sticks at.
6. **Only the reader's scroll moves the bar.** A `ResizeObserver` on the
   body takes the page's height and scroll as the new starting point whenever
   the page changes height, and a scroll seen while the height differs from
   the last one seen is the browser keeping the place (anchoring, a page
   grown shorter): `followScroll(state, delta, resized)` (pure,
   `views/top-bar.ts`) keeps the bar as it is and starts counting again.
7. **Bars at the window's bottom are cleared by the toasts.** A touch
   screen's "Show N trades" under an open field menu (docked to the edge)
   and the Map Art page's Arrange bar (sticky: stuck to the edge while the
   photos go on, at rest a gutter above it at the page's end) sit at the
   window's bottom; a toast stood over them, hiding the button the player
   was about to press. Such a bar marks itself `data-bottom-bar`
   (`BOTTOM_BAR_SELECTOR`). While toasts show, the toast view measures how
   far up every shown bar that reaches into the toasts' band (their height
   and gap above the window's bottom) goes, `innerHeight - bar.top`, and
   raises the region that much (`--toast-clearance`). It measures again
   whenever a bar is added, shows, hides or resizes, the toasts come or go
   (a `ResizeObserver` and a `MutationObserver`), and on any scroll or
   resize (a passive, capturing listener: a sticky bar sticks and comes
   loose without changing size). All of it is added with the first toast
   and removed with the last.

## Consequences

- One rule places the first divider at rest and stuck; a new gallery whose
  first title rises into its bar only sets `--view-divider-rise`.
- A new sticky bar declares its height for the content's clearance and its own
  background layer; it needs no "stuck" state and no scroll listener.
- Focus and `scrollIntoView` from the bars never move the page; a row, photo
  or tile the focus reaches stands whole under the bars. A view switched away
  from and back to comes back exactly where it was left.
- A gallery's scrolling does no layout reads in its scroll handler beyond the
  page's height.
- Whatever relays the page out (a size, a filter, results, a batch of photos)
  leaves the bar as it was.
- A new bar at the window's bottom adds `data-bottom-bar`, and the toasts
  stand above it, docked or sticky (`tests/toast.spec.ts`, "Toasts over the
  bars docked at the window's bottom" and "Toasts over a sticky bar at the
  page's end"; `features/map-art-arrange.feature`, the Arrange bar).
- Guarded by `features/map-art-loading.feature` (the first line in the bar
  scrolled or not, and as far from the bar at rest as stuck; the keyboard
  along the bars; a photo the focus goes back to clear of them; a photo size
  chosen in the stuck bar on a phone) and `features/collectables.feature`
  (each title's sticky place equals its place at rest).
