# ADR-064: A Gallery Draws Again in Place

## Status
**Implemented** - 2026-12. Amended by ADR-066 §7: lit's `render()` is reached
through `renderTemplate()` (`rendering/render.ts`), which also keeps the
focus through the redraw.

## Context

The gallery views (ADR-058: Art and Collectables) are drawn again whenever
the search runs: a new search, the filter, and also every shop data refresh
(every 60 s) and every time the view shows again. Each drawing threw away
what it showed and built it anew:

- the Art view replaced its whole frame (bar, body, arrange bar) and drew
  the photos into a new body, one batch of 120 at a time. A refresh that
  changed one photo's sales emptied the page: every photo in view flashed
  back to a shimmering placeholder and faded in again, and a player 600
  photos down was thrown to the end of the first batch while the next ones
  loaded. The bar went too, so the focus was set again by hand
  (`focusChosen`) and the size control was changed by hand in place;
- Arrange mode's picks and its bar were changed by hand, so they were
  forgotten by any drawing: a refresh or the view shown again dropped the
  picks (the photos' key even held arrange mode, so turning it on and coming
  back drew everything again and scrolled to the top);
- the Collectables view replaced its list, so every item's picture was drawn
  again (its letter, then its textures), and it found its items only when it
  showed: new shop data while it showed left old trade counts;
- a new question kept the old scroll place: "In shops" chosen 200 photos
  down an "All" list showed photo 190 of the new list, its start never seen.

## Decision

1. **lit owns everything a gallery draws, and keeps it.** The frame is
   rendered with `renderTemplate()` in place (its controls keep the focus); items are
   keyed by what they show (`repeat`: a picture's hash, a collectable's key,
   a group's label), so drawn again they keep their element and with it a
   painted canvas or loaded textures; only new items are drawn (the paint
   and texture observers watch what is not drawn yet). Nothing in a gallery
   is changed by hand: a state (arrange mode, picks, the size) is drawn
   again from its owner (`map-art-arrange-mode.ts` holds the picks; the
   cards read them).
2. **The same question keeps the place, a new one starts at the top.**
   `galleryQuestion(show, search)` (`views/gallery-filter.ts`) is the
   filter and the search. Drawn again for the same question (new shop data,
   an arrangement, the view shown again) the view keeps its place: the Art
   view draws at once as many photos as before (`drawInBatches(…, keep)`),
   so the page keeps its height. A new question shows its answer from the
   view's top.
3. Picks are kept while their photos still show (`keepPicked`); a move or a
   save they were made for ends them.

## Consequences

- A refresh while the player looks at a gallery changes only what changed:
  no flash, no jump.
- The Collectables view finds its items again when the shop data changes,
  also while it shows (the trades' identity, as the tab's counter does).
- A new gallery item template must key its items and draw any state from its
  owner. A gallery's body is drawn only with `renderTemplate()`, its messages
  (loading, none, a failure) too: `replaceContent()` would cut lit's markers
  and the next drawing would go nowhere.
- Tested by "New shop data keeps … drawn where they are" in
  `features/map-art.feature` and `features/collectables.feature`, and the
  arrange scenario "A picked photo stays picked when the view shows again".
