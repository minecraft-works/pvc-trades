# ADR-070: Map Pan and Zoom Performance with All Layers Active

## Status
**Implemented** - 2026-12

## Context

When all Map view layers are enabled at once (Players, Player shops, Admin shops, Bookmarks, Collectables, and Art — especially in Double view with Overworld and Nether side by side), panning and zooming degraded noticeably. Investigation identified six compounding bottlenecks:

1. **Unvirtualized shop dots**: Unlike placed tiles (`map/placed-tiles-view.ts`), every shop in the world (~1,184 in the Overworld) kept a permanent Leaflet `L.Marker` mounted in the DOM. Hidden grouped dots used `opacity: 0` instead of detaching, so Leaflet ran `_animateZoom` on all ~1,184 markers during every zoom animation, and `sortOut(zoom)` called `setLatLng()` unconditionally on every dot after each zoom.
2. **Whole-subtree style invalidation on zoom**: `bindMarkerScale()` set `--marker-scale` on `#map-container` during `zoomanim` and `zoom`. Because CSS custom properties inherit, every zoom step invalidated styles across all descendants (tiles, shop dots, placed tiles, players, bookmarks) even though only the selected pin and player dots read `--marker-scale`.
3. **Unbounded tile accumulation and per-tile GPU layers**: `shop-map-tiles.ts` never evicted off-screen tile overlays from the DOM, and `styles/map-dialog.css` promoted every `.leaflet-image-layer` with `will-change: transform; transform: translateZ(0)`. Panning and zooming across multiple levels accumulated hundreds of GPU compositor layers, and `SeamlessImageOverlay._animateZoom` mutated `width`/`height` on every ever-loaded tile including tiles in hidden panes.
4. **Per-frame player DOM/layout thrashing**: `createShopMapPlayers` runs a 60fps `requestAnimationFrame` loop that kept running during pans. Every frame, `player-layer.ts` unconditionally wrote `style.width`, `style.height`, `style.transform`, `--heading`, and `--label-angle`, queried `.player-name` via `querySelector`, and re-ran label collision layout even when nothing moved.
5. **60fps `moveend` storms in Double view**: During a drag, `bindCameraSync` called `setViewAsApp()` (`map.setView(..., { animate: false })`) on every `move` frame, which synchronously fired `moveend` on the secondary map at 60fps — re-running `markers.update()` and `tiles.loadVisible()` on every single drag frame. `mousemove` also mutated `#map-coords.textContent` while dragging.
6. **Heavy placed marker backing stores and CSS filters**: Multi-map art walls allocated full-resolution `width*128 × height*128` `<canvas>` elements inside 36×36 px map markers, `syncVisible()` called `setLatLng` unconditionally on already-attached tiles, and bookmarks/collectables used expensive per-marker paint effects (`filter: drop-shadow`, `mix-blend-mode: plus-lighter` + `mask-image`, 3D `preserve-3d` cubes).

## Decision

### 1. Virtualize shop dots like placed tiles (amends ADR-043 §5, ADR-058 §4)
`createShopDotGroups` (`map/shop-map-groups.ts`) holds lightweight shop records in memory and lazily creates/attaches Leaflet `L.Marker`s **only for visible group leaders (or expanded grid slots) within the padded viewport** (`DRAW_AHEAD = 0.25`). Hidden and off-screen dots are detached from the layer group (`layer.removeLayer`). On `moveend`, `syncVisible()` attaches/detaches markers for the current bounds and skips `setLatLng()` when a marker's coordinates have not changed.

### 2. Scope `--marker-scale` to the elements that use it
`bindMarkerScale()` updates `--marker-scale` only on the selected pin element (and player layer container if needed), never on `#map-container`, eliminating full-map style recalculations during zoom.

### 3. Prune off-screen tiles and avoid per-tile GPU layer promotion (amends ADR-010 §3)
- `createShopMapTiles` (`map/shop-map-tiles.ts`) tracks active tile overlays per level and prunes tiles outside a generous padded viewport (and non-underlay tiles in inactive levels once the backdrop clears) on `moveend`/`zoomend`. Re-visiting an area re-attaches the tile `<img>` from the browser HTTP cache (`max-age=14400`), keeping the DOM and GPU memory bounded without extra server requests.
- `styles/map-dialog.css` removes `will-change: transform` and `transform: translateZ(0)` from individual `.leaflet-image-layer` elements (keeping GPU promotion on the pane/tile container).
- `SeamlessImageOverlay._animateZoom` (`map/tile-loader.ts`) skips padding updates for overlays whose pane is hidden (`display: none`).

### 4. Dirty-check player layer DOM writes
`createPlayerLayer` (`map/player-layer.ts`) caches each edge marker's `.player-name` element and last applied `transform`, `size`, `--label-angle`, `flipped`, `--heading`, and `latLng`. On each animation frame, DOM properties are written only when their value actually changed, and on-map label collision layout is skipped when neither the map view nor on-map player positions changed.

### 5. Suppress 60fps `moveend` work during Double-view drags and cursor drags
- `bindCameraSync` (`map/shop-map-double-view.ts`) marks the secondary map as syncing during `onMove` drags so `markers.update()` and `tiles.loadVisible()` defer until the drag ends (`onEnd`), rather than running on every drag frame.
- `setupCursorCoords` (`map/shop-map-controls-view.ts`) skips `#map-coords` updates while the map is actively dragging (and skips identical text writes).

### 6. Bounded map-art thumbnail canvases and lighter map marker paint
- `drawPictureOnMap` (`map-art/map-art-placed-view.ts`) renders map art thumbnails on the map into a small bounded canvas (at most 64 px on the longest side) instead of full `width*128 × height*128` resolution, keeping aspect ratio intact.
- `placed-tiles-view.ts` skips `marker.setLatLng()` when the displayed position is unchanged.
- Map marker CSS avoids double `filter: drop-shadow` on bookmarks (using lightweight SVG stroke/shadow or single box shadow) and simplifies `mix-blend-mode` glint compositing inside `.placed-marker`.

## Consequences

- Attached Leaflet marker count scales with what fits in the viewport (tens of markers) instead of total world shops (1,184+), keeping zoom animations and `moveend` work constant-time in viewport area.
- Tile DOM nodes and GPU textures stay bounded across long browsing sessions while the browser HTTP cache preserves ADR-010's request budget.
- Player interpolation stays 60fps without triggering per-frame layout/reflow on off-screen edge markers.
- Double view pans both worlds smoothly without triggering 60fps marker/tile rebuilds on the mirrored pane.
- E2E tests verify these invariants deterministically (DOM node bounds, marker culling, canvas dimensions, and sync behavior) without timing-based assertions that flake on slow CI runners.
