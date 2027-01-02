# ADR-066: UI State Through Redraws

## Status
**Implemented** - 2026-12. Found in a UI audit of the Trades view and the
dialogs (desktop and phone); builds on ADR-033 (lit-html rendering), ADR-036
(dialog shell) and ADR-058 (views). Amends ADR-063 §3, ADR-064 §1 and
ADR-065 (§7: one design for rendering and the focus, which the branches
behind ADR-063 to ADR-066 had each started on their own).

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
  container (a dialog's body), or else, inside a dialog, the element the
  dialog opened with (its `autofocus` body, else its first control), with
  `preventScroll`. That last step covers a container with nothing focusable
  in or around it: a dialog's footer whose buttons a request disabled all
  at once (the Sync dialog's "Turn on sync"), which sent the focus to the
  page's body before.
- It does nothing when the focus was outside the container, stayed where it
  was, or the update moved it on purpose.

So a view or dialog redraws its rows after an action and needs no focus code of
its own. Content updated in place (cart lines, route stops, a gallery, the map
art viewer, the Opportunities cards) uses `renderTemplate()`, so lit keeps
the elements and the focus, hover, scroll and painted canvases stay;
`replaceContent()` is for content replaced by another state, and when it
replaces the focused control the keeper puts the focus on the one that took
its place; the watchlist's bell lost its own refocusing. Arrow-key moves inside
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

### 3. A field's menu keeps its frame; its submenus only change the rows

On a wide screen the Buying and Paying menus are a panel that hangs from the
search bar, 620px wide. That placement was tied to the `--grid` class, which
also lays rows out as tiles, so a submenu with list rows (Price change,
Nearby, Shops & owners) dropped back under the field: the menu jumped a
pixel, shrank by 52px and moved its edge each time one opened. Placement and
row layout are now two flags of `getListLayout()` (`quick-search/menu-model.ts`):
`isPanel` (every menu of a field whose menu is a grid, its submenus too:
`.search-suggestions--panel`, the placement and width) and `isGrid` (the
root's or the submenu's own row layout: `.search-suggestions--grid`, tiles).

Each divider in a menu is drawn once: by a section's heading, or under the
back row; the first heading and one right under the back row draw none. A
leftover rule from an old side-by-side layout (a border under an unnamed
section) drew a second line 4px from the first under typed names and under
the back row of list submenus.

### 4. Toasts follow the top dialog

A toast shows inside the top modal dialog (everything outside it is inert),
but the toast view only placed its region when a toast was shown or its
dialog closed. A toast already on screen when a dialog opened (the cart's
"Removed … Undo", then the watchlist) stayed under the new dialog's backdrop:
dimmed, half covered and out of reach. `openDialog()`, the one way to open a
modal, now sends `MODAL_OPENED_EVENT` (`constants/selectors.ts`) from the
dialog, and the toast view moves its region into the new top dialog while
toasts are on screen.

### 5. What a dialog draws at its top is there when it opens

The cheaper cart notice sits above the cart's lines, but its code (`cart-lazy`)
loaded when the cart first opened, so a moment after the dialog showed the
notice appeared and pushed every line down 48px, under a pointer about to
press a line's − or +. Code that draws part of a dialog's first screen is
prefetched after the first data load (`prefetchAfterLoad()` in main.ts, as
the trade details and the watchlist already were) and run at once on
opening when it is in (`loadOnceKeeping().use()`), so it is painted with
the dialog. Only an opening before the prefetch is done still waits.

### 6. What a redraw must keep lives with the list's owner, not in the DOM

The watchlist switched a row to renaming by toggling classes on its elements,
and kept what the add row held only in its input; every redraw (a ★ or a
bell pressed on another row) drew them anew and lost both. Enter did nothing in the rename field and Esc closed the whole
dialog, the new name with it. The list's owner (`favorites-list-input.ts`)
now holds the row being renamed with the name typed for it so far, and the
add row's text, and the template draws from them
(`renderFavoritesList(store, { editing, draft })`, the fields bound with
lit's `live()`, so a value the owner clears is cleared in the field too); the
list is drawn in place (`renderTemplate()`), so the fields stay the same
elements, caret and selection with them. A ★ or bell pressed on another row,
or an item added, keeps the rename's text; Enter saves it, Esc keeps the old
name and the dialog, and the focus goes back to the row's rename button. A
row's state that only the DOM held is the same bug anywhere a list is drawn whole.

### 7. One design for rendering and the focus

Four branches met the same problems at once and solved them each their own
way: lit's `render()` used directly in place (the cart and route lists, the
galleries, the viewer), the focus set again by hand after a redraw (a row's
★, the watchlist's bell), the focus given back with `.focus()` or with the
helper of ADR-063 §3, a dialog shown in the page that put the focus back by
hand in two places. They are one design now, each concern in one place:

| Concern | The one way |
|---|---|
| Drawing a template | `rendering/render.ts`: `renderTemplate()` (in place), `replaceContent()` (another state), `renderToElement()` (Leaflet); lit's `render()` nowhere else (lint) |
| The focus through a redraw | `keepingFocus()` (§1), which both helpers run; code that builds elements itself runs its redraw through `keepFocusThrough()` (render.ts): the virtual list's new rows, so a row's ★ keeps the focus with no code of its own |
| A control that is done | `aria-disabled` (§2), the cards' `cartAddButtonTemplate()` |
| The focus given back (something closed) | `giveFocusBack()` (`rendering/focus-back.ts`, ADR-063 §3, drawn without a ring): `openDialog()` on close, the views on Back, the row menu, the map's Layers panel, the arrange bar's Done |
| A modal that gives way and opens again | `giveWay()` (`dialogs/dialog-utilities.ts`): the cart under a route stop's map, also on Forward (`modal-map-history.ts`); `openDialog()` gives the focus back to the control that had it |
| A dialog shown in the page (Map, Route views) | `showInPage()` (`dialogs/dialog-utilities.ts`): the focus stays where it was |
| A modal as a step in history | `createModalHistory()` (ADR-063) |
| A dialog opened again | its frame built on the first opening and kept (the help, the cart, Opportunities: `renderOpportunitiesDialog()`), its content drawn again in place: it opens on the tab and at the scroll it was left at, unless the opener asks for a tab |
| What a kept frame's content does | its handlers are in the templates (`@click`, `@input`, `@keydown`; a component given to a field once, as it first takes the focus (`@focus`)), reading the data drawn with them: nothing is added to a kept element per drawing, which piled up a handler per opening (the Round trips' shop buttons opened a map per opening). A subscription the content needs has one owner per kept element, stopped before the next (`watching` in `chains-panel.ts`) |
| What shows above the top modal | the toast region follows `MODAL_OPENED_EVENT` (§4) |

The virtual list keeps its own focus rule for scrolling only
(`virtual-list-focus.ts`: a row scrolled out and back keeps the focus by its
index in the list), which no general redraw can know.

## Consequences

- New rendering code gets the focus behaviour without doing anything; a
  direct `import { render } from 'lit-html'` fails lint. A new way to close
  something gives the focus back with `giveFocusBack()`, never `.focus()`.
- Positional matching assumes a redraw keeps the structure; where rows are
  reordered the focus goes to whatever row is at the old place, which is what
  a keyboard user expects after a removal, and still inside the dialog. The
  trade table is the exception: a refresh that lists new trades above the
  focused one would leave the focus on another trade, where Enter or + acts
  on a trade the player never chose, so `renderResults()`
  (`rendering/trade-renderer.ts`) puts it back on the same trade (and the same
  control in its row) when that trade is still drawn ("The trade row focused
  with the keyboard keeps the focus when new trades arrive above it",
  `features/data-refresh.feature`).
- Hosts of "+ Cart" redraw from the list they already computed (Bargains,
  Round trips) instead of computing it again, so the cards don't move.
- Guarded by `tests/dialog-focus.spec.ts` ("Dialog focus when an action
  redraws the dialog's rows": cart stepper and removal, watchlist; "Dialog
  focus while a request holds every button": the Sync dialog's footer) and the
  Bargains keyboard scenario; the menus by `tests/quick-search.spec.ts`
  ("Field menu layout": every submenu at the menu's place and width, no
  boundary with two lines) and `getListLayout()`'s unit test; the toasts by
  `tests/toast.spec.ts` ("a dialog that opens over a toast takes it along");
  the cheaper cart by its scenario "The notice is there as the cart opens";
  the watchlist by "Rename with the keyboard" and "What the add row and a
  rename hold stays while the list changes".
