/**
 * Placed tiles on the results map (collectables and map art, ADR-058):
 * grouped by proximity like shop dots, and virtualized so only visible group
 * leaders near the viewport have Leaflet DOM markers attached. Hidden and
 * off-screen tiles stay lightweight in memory, keeping pan and zoom smooth
 * even with thousands of items.
 *
 * @module map/placed-tiles-view
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import type { ShopLocation } from '../search/shop-filter.js';
import { type DotGroup, groupNearby } from './dot-groups.js';
import { leaflet } from './leaflet.js';
import { toLeafletCoordsRelative } from './map-math.js';
import { EXPAND_MIN_ZOOM, expandGridOffsets } from './placed-expand.js';
import type { PlacedMark } from './result-shops.js';
import { openDotGroup, type ShopSelection } from './shop-map-groups.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldId } from './worlds.js';

/** A placed thing's tile, in pixels: its click area too */
export const PLACED_SIZE = 44;
/** Placed tiles whose centres are closer than this (pixels) would overlap */
const PLACED_COLLIDE_PX = 34;
/** Centre-to-centre spacing between expanded tiles when zoomed in */
const PLACED_EXPAND_STEP_PX = PLACED_SIZE + 4;
/** Stacking: placed things over the shop dots, under the selected shop */
const Z_PLACED = -5000;
/** How far past the map's edges a placed thing is attached ahead, as a share of the map */
const DRAW_AHEAD = 0.25;
/** A selected tile's class: ringed in the pin's colour, in place of the pin */
const SELECTED_TILE = 'placed-marker--selected';
/** How many tiles hide behind a shown one, which then shows stacked */
const BEHIND = 'data-behind';

/** Options for {@link createPlacedTiles} */
export interface PlacedTilesOptions<S extends ShopLocation> {
    readonly worldId: string;
    readonly center: CenterTile;
    readonly shops: readonly S[];
    readonly placedDraw?: (shop: S) => PlacedMark['draw'] | undefined;
    readonly placedKey?: (shop: S) => string | undefined;
    readonly drawn?: ReadonlyMap<string, HTMLElement> | undefined;
    readonly onSelectShop: (shop: S, selection: ShopSelection) => void;
}

/** Public API of the map's placed tiles */
export interface PlacedTiles<S extends ShopLocation> {
    readonly layer: L.LayerGroup;
    readonly update: (always?: boolean) => void;
    readonly setSelected: (shop: S | undefined) => void;
    readonly drawn: () => ReadonlyMap<string, HTMLElement>;
    /** Look up the placed item represented by a marker DOM element */
    readonly shopOf: (element: Element) => S | undefined;
}

/** One placed thing: lightweight until it becomes a visible leader near the viewport */
interface TileRecord<S extends ShopLocation> {
    readonly shop: S;
    readonly latLng: L.LatLng;
    readonly name: string;
    readonly draw: PlacedMark['draw'];
    readonly key: string | undefined;
    marker: L.Marker | undefined;
    slot: HTMLElement | undefined;
}

/**
 * Build a tile's icon content, reusing an already-drawn slot when available
 * @param name - What it is
 * @param existing - Slot drawn earlier (from an off-screen tile or previous markers)
 * @returns Wrapper element and its picture slot
 */
function buildTileIcon(name: string, existing: HTMLElement | undefined): { readonly element: HTMLElement; readonly slot: HTMLElement } {
    const element = renderToElement(html`<span class="shop-dot-more"></span><span class="placed-marker-picture" role="img" aria-label=${name}></span>`);
    const placeholder = element.querySelector<HTMLElement>('.placed-marker-picture');
    if (existing && !existing.isConnected && placeholder) {
        placeholder.replaceWith(existing);
        return { element, slot: existing };
    }
    return { element, slot: placeholder ?? element };
}

/**
 * Update the stacked count and selected ring on an attached tile's DOM element
 * @param element - Marker DOM element
 * @param behindCount - Number of tiles hidden behind this one
 * @param isSelected - Whether this tile is selected
 */
function syncTileAttributes(element: HTMLElement | undefined, behindCount: number, isSelected: boolean): void {
    if (!element) { return; }
    element.classList.toggle(SELECTED_TILE, isSelected);
    const count = behindCount > 0 ? String(behindCount) : undefined;
    if ((element.getAttribute(BEHIND) ?? undefined) === count) { return; }
    if (count === undefined) {
        element.removeAttribute(BEHIND);
        return;
    }
    element.setAttribute(BEHIND, count);
}

/**
 * Collect lightweight tile records for all placed things in one world
 * @param options - Shops, world and draw callbacks
 * @returns Tile records, without creating any DOM or Leaflet markers yet
 */
function collectTiles<S extends ShopLocation>(options: PlacedTilesOptions<S>): TileRecord<S>[] {
    const { shops, worldId, center, placedDraw } = options;
    const tiles: TileRecord<S>[] = [];
    for (const shop of shops) {
        const draw = placedDraw?.(shop);
        if (!draw || getWorldId(shop.world) !== worldId) { continue; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        tiles.push({ shop, draw, latLng: leaflet().latLng(lat, lng), name: shop.shopName ?? 'Placed', key: options.placedKey?.(shop), marker: undefined, slot: undefined });
    }
    return tiles;
}

/**
 * Lazily create a tile's Leaflet marker on first appearance in the viewport
 * @param map - Results map
 * @param tile - Tile record
 * @param drawn - Previously drawn slots by key
 * @param onClick - Click handler for this tile
 * @returns The tile's Leaflet marker
 */
function createTileMarker<S extends ShopLocation>(
    map: L.Map,
    tile: TileRecord<S>,
    drawn: ReadonlyMap<string, HTMLElement> | undefined,
    onClick: () => void,
): L.Marker {
    if (tile.marker) { return tile.marker; }
    const half = PLACED_SIZE / 2;
    const reused = tile.slot ?? (tile.key === undefined ? undefined : drawn?.get(tile.key));
    const { element, slot } = buildTileIcon(tile.name, reused);
    tile.slot = slot;
    const icon = leaflet().divIcon({ className: 'placed-marker', html: element, iconSize: [PLACED_SIZE, PLACED_SIZE], iconAnchor: [half, half] });
    const marker = leaflet().marker(tile.latLng, { icon, keyboard: false, zIndexOffset: Z_PLACED })
        .bindTooltip(() => renderToElement(html`<strong>${tile.name}</strong>`), { className: 'map-shop-tooltip', direction: 'top', offset: [0, -half] });
    marker.on('click', () => {
        if (map.getContainer().isConnected) { onClick(); }
    });
    tile.marker = marker;
    return marker;
}

/** A tile currently shown on the map: where it is placed (exact or expanded) and any tiles still hidden behind it */
interface VisibleTile<S extends ShopLocation> {
    readonly displayLatLng: L.LatLng;
    readonly behind: readonly TileRecord<S>[];
}

/**
 * Place one expanded stack's tiles into `visible` around its anchor pixel
 * @param map - Results map
 * @param visible - Output map of visible tiles
 * @param group - Overlapping tiles and their anchor pixel
 * @param zoom - Current map zoom
 */
function expandGroup<S extends ShopLocation>(
    map: L.Map,
    visible: Map<TileRecord<S>, VisibleTile<S>>,
    group: DotGroup<TileRecord<S>>,
    zoom: number,
): void {
    const slots = expandGridOffsets(group.items.length, PLACED_EXPAND_STEP_PX);
    for (const [index, slot] of slots.entries()) {
        const tile = group.items[index];
        if (!tile) { continue; }
        const displayLatLng = map.unproject(leaflet().point(group.at.x + slot.dx, group.at.y + slot.dy), zoom);
        visible.set(tile, { displayLatLng, behind: slot.behind > 0 ? group.items.slice(slots.length) : [] });
    }
}

/**
 * Resolve which tiles show at a given zoom: stacked when zoomed out, or expanded
 * into a compact grid around their anchor once zoomed in to {@link EXPAND_MIN_ZOOM}
 * @param map - Results map
 * @param ordered - Tiles in ranking order
 * @param zoom - Current map zoom
 * @returns Map of visible tiles to their display position and hidden remainder
 */
function layoutTiles<S extends ShopLocation>(map: L.Map, ordered: readonly TileRecord<S>[], zoom: number): Map<TileRecord<S>, VisibleTile<S>> {
    const visible = new Map<TileRecord<S>, VisibleTile<S>>();
    for (const group of groupNearby(ordered, tile => map.project(tile.latLng, zoom), PLACED_COLLIDE_PX)) {
        const [first, ...rest] = group.items;
        if (!first) { continue; }
        if (rest.length === 0 || zoom < EXPAND_MIN_ZOOM) {
            visible.set(first, { displayLatLng: first.latLng, behind: rest });
        } else {
            expandGroup(map, visible, group, zoom);
        }
    }
    return visible;
}

/**
 * Register a tile's marker DOM element and sync its stacked/selected attributes
 * @param element - Marker DOM element
 * @param tile - Tile record
 * @param behindCount - Number of tiles hidden behind this one
 * @param isSelected - Whether this tile is selected
 * @param elementToShop - Lookup map from marker DOM element to placed item
 */
function attachTileElement<S extends ShopLocation>(
    element: HTMLElement | undefined,
    tile: TileRecord<S>,
    behindCount: number,
    isSelected: boolean,
    elementToShop: WeakMap<Element, S>,
): void {
    if (element) { elementToShop.set(element, tile.shop); }
    syncTileAttributes(element, behindCount, isSelected);
}

/**
 * Detach any attached tiles that are no longer visible or have left the padded viewport
 * @param attached - Currently attached tiles
 * @param visible - Visible tile map for the current zoom
 * @param near - Padded viewport bounds
 * @param layer - Leaflet layer group holding attached markers
 */
function detachOutside<S extends ShopLocation>(
    attached: Set<TileRecord<S>>,
    visible: ReadonlyMap<TileRecord<S>, VisibleTile<S>>,
    near: L.LatLngBounds,
    layer: L.LayerGroup,
): void {
    for (const tile of attached) {
        const shown = visible.get(tile);
        if (!shown || !near.contains(shown.displayLatLng)) {
            if (tile.marker) { layer.removeLayer(tile.marker); }
            attached.delete(tile);
        }
    }
}

/**
 * Create virtualized placed tiles for collectables and map art in one world.
 * Only visible group leaders (or expanded stack members when zoomed in) inside
 * the padded viewport are attached to Leaflet.
 * @param map - Results map
 * @param options - Shops, world, draw callbacks and click handler
 * @returns Placed tiles handle, or undefined when there are none in this world
 */
export function createPlacedTiles<S extends ShopLocation>(map: L.Map, options: PlacedTilesOptions<S>): PlacedTiles<S> | undefined {
    const tiles = collectTiles(options);
    if (tiles.length === 0) { return undefined; }

    const { onSelectShop } = options;
    const layer = leaflet().layerGroup().addTo(map);
    const attached = new Set<TileRecord<S>>();
    const elementToShop = new WeakMap<Element, S>();
    let visible = new Map<TileRecord<S>, VisibleTile<S>>();
    let shownAt: number | undefined;
    let selected: S | undefined;

    const syncVisible = (): void => {
        const near = map.getBounds().pad(DRAW_AHEAD);
        detachOutside(attached, visible, near, layer);
        for (const [tile, { displayLatLng, behind }] of visible) {
            if (!near.contains(displayLatLng)) { continue; }
            const marker = createTileMarker(map, tile, options.drawn, () => {
                const hidden = visible.get(tile)?.behind ?? [];
                onSelectShop(tile.shop, { pan: hidden.length === 0 });
                if (hidden.length > 0) { openDotGroup(map, [tile, ...hidden], { onSelectShop, size: PLACED_SIZE, expandZoom: EXPAND_MIN_ZOOM }); }
            });
            if (!marker.getLatLng().equals(displayLatLng)) { marker.setLatLng(displayLatLng); }
            if (!attached.has(tile)) {
                layer.addLayer(marker);
                attached.add(tile);
            }
            attachTileElement(marker.getElement(), tile, behind.length, tile.shop === selected, elementToShop);
            if (tile.slot && tile.slot.dataset['drawn'] !== 'true') {
                tile.slot.dataset['drawn'] = 'true';
                tile.draw(tile.slot);
            }
        }
    };

    const sortOut = (zoom: number): void => {
        shownAt = zoom;
        const ordered = selected === undefined ? tiles : tiles.toSorted((a, b) => Number(b.shop === selected) - Number(a.shop === selected));
        visible = layoutTiles(map, ordered, zoom);
        syncVisible();
    };

    return {
        layer,
        update(always = false) {
            const zoom = map.getZoom();
            if (always || zoom !== shownAt) { sortOut(zoom); } else { syncVisible(); }
        },
        setSelected(shop) {
            if (shop === selected) { return; }
            selected = shop;
            if (shownAt !== undefined) { sortOut(shownAt); }
        },
        drawn: () => new Map(tiles.flatMap(({ key, slot }) => (key !== undefined && slot?.dataset['drawn'] === 'true' ? [[key, slot] as const] : []))),
        shopOf: element => elementToShop.get(element),
    };
}
