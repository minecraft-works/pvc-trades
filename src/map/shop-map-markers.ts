/**
 * Markers on the results map: a dot for every shop (the better deal showing
 * where they would overlap), what players placed in the world drawn as
 * itself on a small framed tile (the Map view with a gallery on Placed), the
 * pin on the selected shop, and marker sizes that follow the zoom.
 *
 * @module map/shop-map-markers
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import { isAdminShop, type ShopLocation } from '../search/shop-filter.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale, toLeafletCoordsRelative } from './map-math.js';
import type { PlacedMark } from './result-shops.js';
import { createShopDotGroups, HIDDEN_DOT, type ShopDot, type ShopDotGroups } from './shop-map-groups.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldId } from './worlds.js';

/** Shop dot marker: a 22 px click area with the dot drawn inside it */
const SHOP_DOT_ICON_SIZE = 22;
/** Stacking: shop dots below the selected shop */
const Z_SHOP_DOT = -10_000;
/** Stacking for what the results map puts under its shop dots (players, the Nearby origin) */
export const Z_BELOW_SHOP_DOTS = 2 * Z_SHOP_DOT;
/** Stacking of the players on the map of one shop alone: over its dot, so pressing a player never selects the shop under it; under the pin */
export const Z_OVER_SHOP_DOTS = 0;
const Z_SELECTED_SHOP = 10_000;
/** Smallest marker size change worth restyling all markers for */
const MARKER_SCALE_STEP = 0.04;
/** Below this zoom the map container gets the `zoomed-out` class */
const ZOOMED_OUT_BELOW = 0.5;
/** Pin on the selected shop, in pixels */
const PIN_SIZE = 18;
/** A placed thing's tile, in pixels: its click area too */
const PLACED_SIZE = 34;
/** Placed tiles whose centres are closer than this (pixels) would overlap */
const PLACED_COLLIDE_PX = 30;
/** Stacking: placed things over the shop dots, under the selected shop */
const Z_PLACED = Z_SHOP_DOT / 2;
/** How far past the map's edges a placed thing is drawn ahead, as a share of the map: drawn before it scrolls in */
const DRAW_AHEAD = 0.25;

/** Options for {@link createShopMapMarkers} */
export interface ShopMapMarkersOptions<S extends ShopLocation = ShopLocation> {
    /** Map container: carries `--marker-scale` and the `zoomed-out` class */
    readonly container: HTMLElement;
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    /** The shop selected at first, if any: the pin is on it */
    readonly selected: S | undefined;
    /** Shops to show as clickable dots */
    readonly shops: readonly S[];
    /** A modifier for a shop's dot, e.g. its deal (`shop-dot-marker--good`) */
    readonly dotModifier: (shop: S) => string;
    /** How to draw a placed thing, which shows as itself, not as a dot; undefined for a shop */
    readonly placedDraw?: (shop: S) => PlacedMark['draw'] | undefined;
    /** What a placed thing's drawing shows: the same key, the same drawing ({@link PlacedMark.key}) */
    readonly placedKey?: (shop: S) => string | undefined;
    /** Placed things earlier markers drew, by their key: moved onto these markers instead of drawn again */
    readonly drawn?: ReadonlyMap<string, HTMLElement> | undefined;
    /** Which shop shows where dots would overlap: the lowest number */
    readonly dotPriority: (shop: S) => number;
    /** Called when a shop dot is clicked */
    readonly onSelectShop: (shop: S) => void;
    /** A dot's "+N" was clicked, before the map flies in */
    readonly onOpenGroup?: (() => void) | undefined;
}

/** Public API */
export interface ShopMapMarkers<S extends ShopLocation = ShopLocation> {
    /** Pin on the selected shop */
    readonly pin: L.Marker;
    /** Select a shop: the pin moves there and its dot always shows */
    select: (shop: S) => void;
    /** Select no shop: the pin hides and the shop's dot takes its turn with the others */
    deselect: () => void;
    /** Bring dots, marker size and zoom class up to date with the view (after setting it) */
    refresh: () => void;
    /** The placed things drawn so far, by their key: hand them to the markers that take these ones' place */
    drawn: () => ReadonlyMap<string, HTMLElement>;
    /** Take the dots, the placed things, the pin and a group's list off the map, and stop following it */
    remove: () => void;
}

/**
 * Create a clickable dot for every shop in this world; hovering shows the
 * shop's name. A modifier gives a dot its deal's colour, else it is
 * black-and-white, so it doesn't compete with the selected shop (blue).
 * They are map markers, so they move with the zoom animation, at one size.
 * All dots (at most a few hundred shops) are on the map; where they would
 * overlap only the best deal shows, with a "+N" (shop-map-groups.ts).
 * @param map - Results map
 * @param options - Shops, world and click handler
 * @returns The grouped dots, and the layer that holds them
 */
function addShopDots<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): { readonly groups: ShopDotGroups<S>; readonly layer: L.LayerGroup } {
    const { shops, worldId, center, onSelectShop, onOpenGroup } = options;
    const dotSize = SHOP_DOT_ICON_SIZE;
    const half = dotSize / 2;
    const icons = new Map<string, L.DivIcon>();
    const iconFor = (shop: S): L.DivIcon => {
        const modifier = options.dotModifier(shop);
        let icon = icons.get(modifier);
        if (!icon) {
            icon = leaflet().divIcon({
                className: modifier ? `shop-dot-marker shop-dot-marker--${modifier}` : 'shop-dot-marker',
                html: '<span class="shop-dot"></span><span class="shop-dot-more"></span>',
                iconSize: [dotSize, dotSize],
                iconAnchor: [half, half],
            });
            icons.set(modifier, icon);
        }
        return icon;
    };
    const layer = leaflet().layerGroup().addTo(map);
    const dots: ShopDot<S>[] = [];
    for (const shop of shops) {
        if (getWorldId(shop.world) !== worldId || options.placedDraw?.(shop)) { continue; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        const name = shop.shopName ?? shop.shopOwner ?? 'Shop';
        const ownerName = isAdminShop(shop) ? 'admin shop' : shop.shopOwner;
        const owner = shop.shopName && shop.shopOwner ? ` · ${ownerName}` : '';
        const marker = leaflet().marker([lat, lng], { icon: iconFor(shop), keyboard: false, zIndexOffset: Z_SHOP_DOT })
            // No trade count here: the pill's "All N trades" counts every shop with this name
            .bindTooltip(() => renderToElement(html`<strong>${name}</strong>${owner}`), {
                className: 'map-shop-tooltip',
                direction: 'top',
                offset: [0, -half],
            });
        layer.addLayer(marker);
        dots.push({ shop, marker });
    }
    return { layer, groups: createShopDotGroups(map, { dots, onSelectShop, onOpenGroup, size: dotSize, priority: options.dotPriority }) };
}

/** What players placed in the world, on the map: grouped like the dots, each drawn once it comes in sight */
interface PlacedTiles<S extends ShopLocation> {
    readonly groups: ShopDotGroups<S>;
    readonly layer: L.LayerGroup;
    /** The tiles drawn so far, by their key */
    readonly drawn: () => ReadonlyMap<string, HTMLElement>;
    /** Draw the tiles in sight (and a little past the edges) that show and aren't drawn yet */
    readonly drawInSight: () => void;
    /** Ring the selected thing's tile (the pin would cover it); undefined for none */
    readonly ring: (shop: S | undefined) => void;
}

/** A selected tile's class: ringed in the pin's colour, in place of the pin */
const SELECTED_TILE = 'placed-marker--selected';

/**
 * A placed thing's tile: its picture's slot, drawn when it comes in sight,
 * or the slot an earlier tile of the same thing drew (moved in, not drawn again)
 * @param name - What it is
 * @param drawn - The slot drawn before, if any
 * @returns The tile's content
 */
function placedIcon(name: string, drawn: HTMLElement | undefined): HTMLElement {
    const icon = renderToElement(html`<span class="placed-marker-picture" role="img" aria-label=${name}></span><span class="shop-dot-more"></span>`);
    // A slot still on the map belongs to another tile (the same thing twice): this one draws its own
    if (drawn && !drawn.isConnected) { icon.querySelector('.placed-marker-picture')?.replaceWith(drawn); }
    return icon;
}

/**
 * Add a tile for everything placed in this world: the thing itself (an item,
 * a picture) on a small framed tile, over the shop dots; where tiles would
 * overlap the first shows with a "+N", as the dots do. A tile is drawn only
 * once it shows near the map's view: a far-off picture isn't fetched
 * @param map - Results map
 * @param options - Shops, world and click handler
 * @returns The grouped tiles, or undefined without any
 */
function addPlacedTiles<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): PlacedTiles<S> | undefined {
    const { shops, worldId, center, onSelectShop, onOpenGroup, placedDraw } = options;
    const half = PLACED_SIZE / 2;
    const layer = leaflet().layerGroup();
    const tiles: (ShopDot<S> & { readonly draw: PlacedMark['draw']; readonly key: string | undefined })[] = [];
    for (const shop of shops) {
        const draw = placedDraw?.(shop);
        if (!draw || getWorldId(shop.world) !== worldId) { continue; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        const name = shop.shopName ?? 'Placed';
        const key = options.placedKey?.(shop);
        const icon = leaflet().divIcon({
            className: 'placed-marker',
            html: placedIcon(name, key === undefined ? undefined : options.drawn?.get(key)),
            iconSize: [PLACED_SIZE, PLACED_SIZE],
            iconAnchor: [half, half],
        });
        const marker = leaflet().marker([lat, lng], { icon, keyboard: false, zIndexOffset: Z_PLACED })
            .bindTooltip(() => renderToElement(html`<strong>${name}</strong>`), { className: 'map-shop-tooltip', direction: 'top', offset: [0, -half] });
        layer.addLayer(marker);
        tiles.push({ shop, marker, draw, key });
    }
    if (tiles.length === 0) { return undefined; }
    layer.addTo(map);
    const groups = createShopDotGroups(map, { onSelectShop, onOpenGroup, dots: tiles, size: PLACED_SIZE, collide: PLACED_COLLIDE_PX, priority: () => 0 });
    return {
        groups,
        layer,
        drawn: () => new Map(tiles.flatMap(({ marker, key }) => {
            const slot = marker.getElement()?.querySelector<HTMLElement>('.placed-marker-picture');
            return key !== undefined && slot?.dataset['drawn'] === 'true' ? [[key, slot] as const] : [];
        })),
        drawInSight: () => {
            const near = map.getBounds().pad(DRAW_AHEAD);
            for (const { marker, draw } of tiles) {
                const element = marker.getElement();
                const slot = element?.querySelector<HTMLElement>('.placed-marker-picture');
                if (!element || !slot || slot.dataset['drawn'] === 'true' || element.classList.contains(HIDDEN_DOT) || !near.contains(marker.getLatLng())) { continue; }
                slot.dataset['drawn'] = 'true';
                draw(slot);
            }
        },
        ring: (selected) => {
            for (const { shop, marker } of tiles) { marker.getElement()?.classList.toggle(SELECTED_TILE, shop === selected); }
        },
    };
}

/**
 * Marker sizes follow the zoom: set to the target size when a zoom animation
 * starts, so CSS animates the size alongside the map. Continuous zooms (pinch)
 * fire 'zoom' every frame; restyling ~1000 markers each time is costly, so
 * the size only updates once it changed noticeably.
 * @param map - Shop map
 * @param container - Element that carries `--marker-scale`
 * @param ends - Collects what stops following the zoom
 * @returns Function that sets the size for a zoom
 */
function bindMarkerScale(map: L.Map, container: HTMLElement, ends: (() => void)[]): (zoom: number) => void {
    let markerScale = 0;
    const setMarkerScale = (zoom: number): void => {
        const scale = getMarkerScale(zoom);
        if (Math.abs(scale - markerScale) < MARKER_SCALE_STEP) { return; }
        markerScale = scale;
        container.style.setProperty('--marker-scale', scale.toFixed(3));
    };
    const onZoomAnim = (event: L.ZoomAnimEvent): void => { setMarkerScale(event.zoom); };
    const onZoom = (): void => { setMarkerScale(map.getZoom()); };
    map.on('zoomanim', onZoomAnim);
    map.on('zoom', onZoom);
    ends.push(() => { map.off('zoomanim', onZoomAnim); map.off('zoom', onZoom); });
    return setMarkerScale;
}

/**
 * The pin on the selected shop
 * @param map - Shop map
 * @param at - Where the selected shop is, if any
 * @returns The pin, on the map
 */
function addPin(map: L.Map, at: L.LatLngLiteral | undefined): L.Marker {
    return leaflet().marker(at ?? [0, 0], {
        icon: leaflet().divIcon({
            className: 'leaflet-pin-marker',
            html: '<span class="pin-dot"></span>',
            iconSize: [PIN_SIZE, PIN_SIZE],
            iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
        }),
        interactive: false,
        // Never a tab stop: invisible while nothing is selected
        keyboard: false,
        zIndexOffset: Z_SELECTED_SHOP,
        opacity: at ? 1 : 0,
    }).addTo(map);
}

/**
 * Add the shop dots, the placed things and the pin to a shop map, until
 * they are removed: the map, its view and its tiles stay when other markers
 * take their place (the Map view's layers, a refresh)
 * @param map - Shop map
 * @param options - Container, shops, world and the selected shop
 * @returns Pin, selection, a refresh function and their removal
 */
export function createShopMapMarkers<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): ShopMapMarkers<S> {
    const { container, center } = options;
    const ends: (() => void)[] = [];
    const setMarkerScale = bindMarkerScale(map, container, ends);
    const dots = addShopDots(map, options);
    const placed = addPlacedTiles(map, options);
    let selected = options.selected;
    const update = (always = false): void => {
        dots.groups.update(always);
        placed?.groups.update(always);
        placed?.drawInSight();
        // The tiles are in the page only once the map has its view
        placed?.ring(selected);
    };
    const onMoveEnd = (): void => { update(); };
    map.on('moveend', onMoveEnd);
    const toLatLng = (shop: S): L.LatLngLiteral => toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    const pin = addPin(map, options.selected && toLatLng(options.selected));
    const setSelected = (shop: S | undefined): void => {
        selected = shop;
        dots.groups.setSelected(shop);
        placed?.groups.setSelected(shop);
        placed?.ring(shop);
        // A placed thing's tile is ringed instead: the pin would cover what it shows
        if (shop && options.placedDraw?.(shop)) { pin.setOpacity(0); }
    };
    setSelected(options.selected);

    const updateZoomClass = (): void => { container.classList.toggle('zoomed-out', map.getZoom() < ZOOMED_OUT_BELOW); };
    map.on('zoomend', updateZoomClass);
    ends.push(() => { map.off('moveend', onMoveEnd); map.off('zoomend', updateZoomClass); });

    return {
        pin,
        select(shop) {
            pin.setLatLng(toLatLng(shop));
            pin.setOpacity(1);
            setSelected(shop);
        },
        deselect() {
            pin.setOpacity(0);
            setSelected(undefined);
        },
        refresh() {
            setMarkerScale(map.getZoom());
            update(true);
            updateZoomClass();
        },
        drawn: () => placed?.drawn() ?? new Map(),
        remove() {
            for (const end of ends) { end(); }
            for (const layer of [dots.layer, placed?.layer, pin]) { layer?.remove(); }
            // A group's list of shops picks among these dots
            map.closePopup();
        },
    };
}
