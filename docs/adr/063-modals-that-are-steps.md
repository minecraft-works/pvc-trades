# ADR-063: Modals That Are Steps, and the Focus Given Back

## Status
**Implemented** - 2026-12. Extends ADR-058 §4 (the address and Back) and
ADR-033 (cascade layers). Amended by ADR-066 §7: the helper of §3 is the
one way the focus is given back, also by what closes without being a dialog
(the row menu, the map's Layers panel, the arrange bar), and by a modal that
gave way to another (`giveWay()`) when it opens again.

## Context

Several navigation glitches had one cause each, shared by more than the
place they showed up:

- **A modal reached by a step closed without undoing it.** A picture pressed
  on the Map view shows the Art view with the picture large in the viewer
  (ADR-058 §2a): one step, one history entry. Back undid it, but Escape and
  the viewer's ✕ only closed the viewer, leaving the player on the Art view
  they never chose (in Arrange mode, if they had left it on there). The
  viewer had no history entry of its own anywhere: Back from a photo opened
  in the gallery left the gallery, and Back from a row's picture left the
  page, often the site (on a phone, the usual way to close a full-screen
  picture). Only the modal map was an entry, wired by hand
  (`app/modal-map-history.ts`).
- **Back re-ran a search that had not changed.** The URL sync put the
  entry's search back and searched again on every Back, even between
  entries of the same search (a view's, a modal's): the rows were drawn
  again, so the focus given back to a row's button found it gone, and the
  Map view saw new results and fitted the map again.
- **The focus given back drew a ring in some places only.** A button that
  gets the focus back when a dialog closes is drawn without a ring
  (`.focus-restored`), but that rule sat in the `base` layer, and every
  later layer's own `:focus-visible` outline (the view tabs, the photos)
  beat it. Back to a view gave the focus back without the class at all.

## Decision

1. **A modal the player opens to look at something is a history entry**
   (`app/modal-history.ts`, `createModalHistory`). The entry holds what it
   shows next to the state of the entry it follows, written and read by
   the modal's own pure functions (`views/map-entry.ts`,
   `map-art/map-art-viewer-entry.ts`). Back past the entry closes it; Back
   or Forward to it, or a reload on it (`resume`), opens it again as the
   entry says; its ✕, Escape and backdrop end the entry (`dismiss`: Back,
   once, however often Escape is pressed). Opened with a step that already
   made its entry (a view shown for it), it **joins** that entry, so one
   Back or one Escape undoes both. A step out of it (the viewer's
   `N trades →`) leaves its entry below: Back returns to the picture. What
   it shows within the step (the viewer's ‹ ›) is noted in the entry, so
   Forward shows the same picture. The modal map and the Map Art viewer
   use it; the viewer's entries are kept from the history updates' start
   (`map-art-page-loader.ts`), before the viewer's code loads.
2. **Back or Forward to an entry of the search shown re-applies nothing**
   (`quick-search/url-sync.ts`): the entry's address is compared with the
   search's own (`searchHref`), the one serialisation of a search.
3. **The focus given back goes through one helper**
   (`rendering/focus-back.ts`: `giveFocusBack`, `markFocusBack`), used by
   `openDialog()` and the views (and, ADR-066 §7, by everything else that
   closes), and its look lives in a new last-but-one
   cascade layer, **`states`** (`styles/states.css`), for states of the page
   that every component's look gives way to. A component's ring in any
   layer, now or later, yields to it without `!important` or a selector
   per component.

## Consequences

- Escape, ✕ and Back agree everywhere a modal is a step; the player lands
  where they were (the Map view, the gallery, the trades), and a phone's
  Back closes a full-screen picture instead of leaving the site.
- A new modal that is a step gets all of this from `createModalHistory`
  with a read/write pair and show/hide.
- History states carry a little more (the viewer's picture, and for a row's
  item its hashes).
- **A step that can't show is undone**: a modal whose code or data can't be
  had leaves its entry (`dismiss`, after the failure is told), and a view
  whose code can't be had goes Back to the view it was chosen from
  (`Views.fallBack`; for an address that named it, the trades in the same
  entry). Before, both left an entry that showed nothing new, so the next
  Back seemed to do nothing.
- Guarded by `src/app/modal-history.test.ts`, the viewer's entry tests, the
  Back scenarios of `map-art-viewer.feature`, `map-art-rows.feature` and
  `map-layers.feature`, and `tests/dialog-focus.spec.ts` (no visible button
  keeps a ring with `.focus-restored`).
