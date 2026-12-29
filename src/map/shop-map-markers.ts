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
import { createPlacedTiles, PLACED_SIZE } from './placed-tiles-view.js';
import type { PlacedMark } from './result-shops.js';
import { createShopDotGroups, type ShopDot, type ShopDotGroups, type ShopSelection } from './shop-map-groups.js';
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
    /** A modifier for a shop's dot, e.g. what it is (`shop-dot-marker--admin`) */
    readonly dotModifier: (shop: S) => string;
    /** How to draw a placed thing, which shows as itself, not as a dot; undefined for a shop */
    readonly placedDraw?: (shop: S) => PlacedMark['draw'] | undefined;
    /** What a placed thing's drawing shows: the same key, the same drawing ({@link PlacedMark.key}) */
    readonly placedKey?: (shop: S) => string | undefined;
    /** How to draw the selected shop's clicked trade item in place of the blue pin */
    readonly selectedDraw?: (shop: S) => PlacedMark['draw'] | undefined;
    /** Accessible name of the selected shop's clicked trade item */
    readonly selectedLabel?: (shop: S) => string | undefined;
    /** Placed things earlier markers drew, by their key: moved onto these markers instead of drawn again */
    readonly drawn?: ReadonlyMap<string, HTMLElement> | undefined;
    /** Which shop shows where dots would overlap: the lowest number */
    readonly dotPriority: (shop: S) => number;
    /** Called when a shop dot or a placed tile is clicked (with a "+N" too, before the map flies in) */
    readonly onSelectShop: (shop: S, selection: ShopSelection) => void;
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
    /** Look up the shop or placed item represented by a marker DOM element */
    shopOf: (element: Element) => S | undefined;
    /** Screen viewport point of the currently selected shop/placed marker, if any */
    selectedPoint: () => { readonly x: number; readonly y: number } | undefined;
    /** Take the dots, the placed things, the pin and a group's list off the map, and stop following it */
    remove: () => void;
}

/**
 * Create a clickable dot for every shop in this world; hovering shows the
 * shop's name. A modifier gives a dot its deal's colour, else it is
 * black-and-white, so it doesn't compete with the selected shop (blue).
 * They are map markers, so they move with the zoom animation, at one size.
 * All dots (at most a few hundred shops) are on the map; where they would
 * overlap only the best deal shows, stacked (shop-map-groups.ts).
 * @param map - Results map
 * @param options - Shops, world and click handler
 * @returns The grouped dots, and the layer that holds them
 */
function addShopDots<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): { readonly groups: ShopDotGroups<S>; readonly layer: L.LayerGroup; readonly dots: readonly ShopDot<S>[] } {
    const { shops, worldId, center, onSelectShop } = options;
    const dotSize = SHOP_DOT_ICON_SIZE;
    const half = dotSize / 2;
    const icons = new Map<string, L.DivIcon>();
    const iconFor = (shop: S): L.DivIcon => {
        const modifier = options.dotModifier(shop);
        let icon = icons.get(modifier);
        if (!icon) {
            icon = leaflet().divIcon({
                className: modifier ? `shop-dot-marker shop-dot-marker--${modifier}` : 'shop-dot-marker',
                html: '<span class="shop-dot-more"></span><span class="shop-dot"></span>',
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
    return { layer, dots, groups: createShopDotGroups(map, { dots, onSelectShop, size: dotSize, priority: options.dotPriority }) };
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
 * Default blue pin icon for a selected shop
 * @returns DivIcon with the blue pin dot
 */
function bluePinIcon(): L.DivIcon {
    return leaflet().divIcon({
        className: 'leaflet-pin-marker',
        html: '<span class="pin-dot"></span>',
        iconSize: [PIN_SIZE, PIN_SIZE],
        iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
    });
}

/**
 * Trade-item pin icon for a shop opened from a clicked trade row: shows the trade item instead of the blue pin
 * @param label - Item name
 * @param draw - Draws the item into the tile's picture slot
 * @returns DivIcon showing the trade item
 */
function itemPinIcon(label: string, draw: PlacedMark['draw']): L.DivIcon {
    const wrapper = renderToElement(html`<span class="placed-marker-picture" role="img" aria-label=${label}></span>`);
    const slot = wrapper.querySelector<HTMLElement>('.placed-marker-picture');
    if (slot) { draw(slot); }
    return leaflet().divIcon({
        className: 'leaflet-pin-marker leaflet-pin-marker--item',
        html: wrapper,
        iconSize: [PLACED_SIZE, PLACED_SIZE],
        iconAnchor: [PLACED_SIZE / 2, PLACED_SIZE / 2],
    });
}

/**
 * The pin on the selected shop
 * @param map - Shop map
 * @param at - Where the selected shop is, if any
 * @returns The pin, on the map
 */
function addPin(map: L.Map, at: L.LatLngLiteral | undefined): L.Marker {
    return leaflet().marker(at ?? [0, 0], {
        icon: bluePinIcon(),
        interactive: false,
        // Never a tab stop: invisible while nothing is selected
        keyboard: false,
        zIndexOffset: Z_SELECTED_SHOP,
        opacity: at ? 1 : 0,
    }).addTo(map);
}

function shopTooltipElement<S extends ShopLocation>(shop: S): HTMLElement {
    const name = shop.shopName ?? shop.shopOwner ?? 'Shop';
    const ownerName = isAdminShop(shop) ? 'admin shop' : shop.shopOwner;
    const owner = shop.shopName && shop.shopOwner ? ` · ${ownerName}` : '';
    return renderToElement(html`<strong>${name}</strong>${owner}`);
}

function bindSelectedTooltip<S extends ShopLocation>(pin: L.Marker, shop: S, offset: number): void {
    pin.bindTooltip(() => shopTooltipElement(shop), {
        permanent: true,
        className: 'map-shop-tooltip map-shop-tooltip--selected',
        direction: 'top',
        offset: [0, -offset],
    }).openTooltip();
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
    const placed = createPlacedTiles(map, options);
    const toLatLng = (shop: S): L.LatLngLiteral => toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    const pin = addPin(map, options.selected && toLatLng(options.selected));
    let selectedShop: S | undefined = options.selected;
    const syncPinPosition = (): void => {
        if (selectedShop) { pin.setLatLng(dots.groups.positionOf(selectedShop) ?? toLatLng(selectedShop)); }
    };
    const update = (always = false): void => { dots.groups.update(always); placed?.update(always); syncPinPosition(); };
    const onMoveEnd = (): void => { update(); };
    map.on('moveend', onMoveEnd);
    const defaultPin = bluePinIcon();
    let pinShowingItem = false;
    const applyPinAppearance = (shop: S, isPlaced: boolean): number => {
        if (isPlaced) { pin.setOpacity(0); return PLACED_SIZE / 2; }
        const itemDraw = options.selectedDraw?.(shop);
        if (itemDraw) {
            pin.setIcon(itemPinIcon(options.selectedLabel?.(shop) ?? shop.shopName ?? 'Trade item', itemDraw));
            pinShowingItem = true;
        } else if (pinShowingItem) {
            pin.setIcon(defaultPin);
            pinShowingItem = false;
        }
        pin.setOpacity(1);
        return pinShowingItem ? PLACED_SIZE / 2 : PIN_SIZE / 2;
    };
    const setSelected = (shop: S | undefined): void => {
        selectedShop = shop;
        dots.groups.setSelected(shop);
        placed?.setSelected(shop);
        pin.unbindTooltip();
        if (!shop) { pin.setOpacity(0); return; }
        syncPinPosition();
        bindSelectedTooltip(pin, shop, applyPinAppearance(shop, Boolean(options.placedDraw?.(shop))));
    };
    setSelected(options.selected);

    const updateZoomClass = (): void => { container.classList.toggle('zoomed-out', map.getZoom() < ZOOMED_OUT_BELOW); };
    map.on('zoomend', updateZoomClass);
    ends.push(() => { map.off('moveend', onMoveEnd); map.off('zoomend', updateZoomClass); });

    return {
        pin,
        select: setSelected,
        deselect: () => { setSelected(undefined); },
        refresh: () => { setMarkerScale(map.getZoom()); update(true); updateZoomClass(); },
        drawn: () => placed?.drawn() ?? new Map(),
        shopOf: element => (element instanceof HTMLElement ? dots.dots.find(dot => dot.marker.getElement() === element)?.shop : undefined) ?? placed?.shopOf(element),
        selectedPoint() {
            const point = selectedShop ? map.latLngToContainerPoint(pin.getLatLng()) : undefined;
            const rect = point ? map.getContainer().getBoundingClientRect() : undefined;
            return point && rect ? { x: rect.left + point.x, y: rect.top + point.y } : undefined;
        },
        remove() {
            for (const end of ends) { end(); }
            for (const layer of [dots.layer, placed?.layer, pin]) { layer?.remove(); }
            map.closePopup();
        },
    };
}
