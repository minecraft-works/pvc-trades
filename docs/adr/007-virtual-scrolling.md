# ADR-007: Virtual Scrolling for Large Lists

## Status
**Implemented** - 2024. **Revised** 2026-11: the `virtual-scroller` package was
replaced by an in-house list (`src/rendering/virtual-list.ts`), see ADR-021.
**Revised** 2026-12: Accessibility section (roving tab stop, keyboard reach).

## Context

The trade list shows up to ~7,000 trades. Rendering every row as DOM nodes
(~20 nodes per row) blocks the main thread on each search, uses a lot of
memory and makes scrolling janky.

## Decision

Render only the rows in and around the viewport. The page itself scrolls (no
inner scroll container), so the sticky search bar and header stay simple.

`createVirtualList(container, renderItem)` in `src/rendering/virtual-list.ts`:

- Rows have one fixed height (single-line grid rows; names truncate with an
  ellipsis). The height is measured from the first rendered row and again on
  resize.
- `getVisibleRange()` (pure, unit-tested) turns the scroll offset into the
  index range to render, plus 10 rows of overscan on each side.
- `padding-top`/`padding-bottom` on the container stand in for the rows that
  are not rendered, so the page height and scrollbar stay correct.
- On scroll (once per animation frame) rows that leave the range are removed
  and new ones are added at the edges. Rows that stay in range are kept, so a
  focused row keeps focus (see Accessibility below).
- `setItems()` re-creates the visible rows (row content depends on cart,
  favourites and deviation state); `destroy()` removes rows, padding and
  listeners, used when a search has no results.

```typescript
const list = createVirtualList(container, createTradeRowElement);
list.setItems(results);   // after every search
list.destroy();           // when showing "No trades found"
```

Rows are created by the renderer with their own event handlers; rows that
scroll out of range are discarded, so no recycling logic is needed.

## Rationale

The previous dependency (`virtual-scroller`, 18 kB gzip) supported variable
item heights, which this list does not need. Fixed-height windowing is ~150
lines, has no dependency, and keeps the focus/keyboard behaviour under our
control.

## Consequences

- Rows must keep a uniform height. A row that wraps or grows would desync the
  padding from the real positions; keep row content single-line (the Playwright
  spec `tests/virtual-scroll.spec.ts` checks consistent row heights).
- Behaviour is covered by `tests/virtual-scroll.spec.ts` (DOM row count,
  padding, scroll in both directions, search integration, empty results); `tests/grid-a11y.spec.ts` covers accessibility.

## Accessibility

The list is the body of an ARIA grid (`#table-container`, `role="grid"`,
`aria-multiselectable`): the header is row 1, `#results` is the row group.

- **Position:** the grid's `aria-rowcount` is the number of results plus the
  header; every rendered row has `role="row"` and `aria-rowindex` (results are
  rows 2 and up). Assistive technology therefore reports "row 342 of 501"
  although only about 40 rows exist.
- **Row focus code, loaded on demand:** the bundle budget has no room for more
  in the initial chunk, so `src/rendering/virtual-list-focus.ts` is loaded (ADR-021)
  the first time a row gets the focus (`app/trade-rows.ts`). The list itself
  knows nothing of it: the module reads `aria-rowindex`, the grid's
  `aria-rowcount` and the `--row-height` property, and watches the rows with a
  `MutationObserver`.
- **One tab stop** (roving tabindex): once loaded, only the current row and the
  buttons inside it are in the tab order; the other rows have `tabindex="-1"`.
  Tab enters the grid once and leaves it again. The current row is the one that
  last had focus (an edge row while that one is not rendered). Until the module
  has loaded, which takes a moment after the first Tab into the grid, every row
  is a tab stop.
- **Keys on a row:** ↑/↓ move to the neighbouring row (the overscan keeps it
  rendered while the focus scrolls the list), Shift+↑/↓ extend the selection,
  Esc (or ↑ on the top row) returns to the search field, Enter opens the map.
  Page Up/Down (10 rows), Home and End are handled by the loaded module: when the
  target row is not rendered it scrolls the page there, waits for the list's
  next frame and focuses the row, so a row far down is reachable by keyboard
  although it was not in the DOM.
- **Focus survives recycling:** when the focused row is removed (rows re-created
  by `setItems()`, or scrolled out of range) the module moves the focus to the
  row with the same index, or the nearest rendered one, without scrolling.
  Chrome sends `focusout` for the removed row too, so a `focusout` only counts
  when the row is still in the DOM a microtask later.
- **Announcements:** `#results-status` (`role="status"`, visually hidden) says
  "N trades found" after every search; the empty state is a real row.
- **No transitions on the list:** the list's padding and offset must apply at
  once, or focusing a far row does not scroll to it. `#results` declares no
  transition, and reduced motion and the tests switch transitions off rather
  than shortening them (ADR-003); a 0.01 ms transition on every property used
  to apply the new padding a frame late.
- Axe finds nothing on the page, the grid or the dialogs, and
  `tests/grid-a11y.spec.ts` also checks the row attributes, the tab stop and the
  keyboard reach of a far row.

### Keeping the trade in view through a refresh

A browser keeps what the reader looks at in place when content comes in above
it (scroll anchoring), but the list's top padding stands in for the rows above:
when new shop data lists trades above the one in view, the padding grows and
the anchoring sees nothing to keep, so the page kept its `scrollY` and the
trades slid up under the reader (on a phone, under their finger), every minute.

- **The list anchors itself:** `setItems(items, { keyOf })` notes the item in
  the middle of the window before it replaces the items (`getMiddleRow()`, only
  while the list is scrolled into: at its top, new rows simply show), finds it
  again among the new ones by its key and scrolls by the rows it moved, then
  draws the new place at once, before the browser paints. A trade that is gone
  leaves the scroll as it was.
- **Only for the same question:** the search (`search-sort.ts`) passes
  `keepInView` when the fields' text, the scope, the sort and the header's
  toggles are those of the rows shown, as at a refresh or when the trends
  arrive. Another question is another list and starts where it always did.
- **No cost on the scroll path:** the scroll handler is unchanged; a refresh
  pays one extra `scrollBy` and moves the rows it brought in. The Performance
  specs in `tests/virtual-scroll.spec.ts` check that such a refresh builds only
  the rows in view and that scrolling on reuses rows; `data-refresh.feature`
  checks the trade in the middle of a phone's window.

### Known limitation

Rows outside the window do not exist, so a screen reader's browse mode cannot
read them and the browser's find-in-page (Ctrl+F) does not see them. This is
inherent to windowing. Mitigations: the search fields narrow the list to what
matters (the status announces the count), the keyboard moves through every row
(Home/End/Page keys render the target), and `aria-rowcount`/`aria-rowindex` tell
where a row sits among all of them. A "show everything" mode was not added: the
cost of rendering ~7,000 rows is what this decision avoids.
