/**
 * Markers on the results map: a dot for every shop (grouped where they
 * would overlap), the pin on the selected shop, and marker sizes that follow
 * the zoom.
 *
 * @module map/shop-map-markers
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import { isAdminShop, type ShopLocation } from '../search/shop-filter.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale, toLeafletCoordsRelative } from './map-math.js';
import { createShopDotGroups, type ShopDot, type ShopDotGroups } from './shop-map-groups.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldId } from './worlds.js';

/** Shop dot marker: a 22 px click area with the dot drawn inside it */
const SHOP_DOT_ICON_SIZE = 22;
/** Stacking: shop dots below the selected shop */
const Z_SHOP_DOT = -10_000;
/** A grouped dot (with its count) above the single dots, still below the selected shop */
const Z_GROUP_DOT = Z_SHOP_DOT / 2;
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
    /** A modifier for a shop's dot, e.g. its deal (`shop-dot-marker--good`) */
    readonly dotModifier: (shop: S) => string;
    /** Dots that would overlap are drawn as one with a count, with this modifier */
    readonly groupModifier: (shops: readonly S[]) => string;
    /** Called when a shop dot is clicked */
    readonly onSelectShop: (shop: S) => void;
    /** A grouped dot was clicked, before the map flies to it */
    readonly onOpenGroup?: ((shops: readonly S[]) => void) | undefined;
}

/** Public API */
export interface ShopMapMarkers<S extends ShopLocation = ShopLocation> {
    /** Pin on the selected shop */
    readonly pin: L.Marker;
    /** Select a shop: the pin moves there and its dot leaves any group */
    select: (shop: S) => void;
    /** Select no shop: the pin hides and the shop's dot joins the others */
    deselect: () => void;
    /** Spread these shops around their spots, each with a line to it (none: close the spread) */
    spread: (shops: readonly S[]) => void;
    /** The shops spread now */
    spreadShops: () => readonly S[];
    /** Bring dots, marker size and zoom class up to date with the view (after setting it) */
    refresh: () => void;
}

/**
 * Create a clickable dot for every shop in this world; hovering shows the
 * shop's name. A modifier gives a dot its deal's colour, else it is
 * black-and-white, so it doesn't compete with the selected shop (blue).
 * They are map markers, so they move with the zoom animation and scale with
 * `--marker-scale`. All dots (at most a few hundred shops) are on the map,
 * overlapping ones grouped (shop-map-groups.ts).
 * @param map - Results map
 * @param options - Shops, world and click handler
 * @returns The grouped dots
 */
function addShopDots<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): ShopDotGroups<S> {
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
                html: '<span class="shop-dot"></span>',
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
        if (getWorldId(shop.world) !== worldId) { continue; }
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
            })
            .on('click', () => { onSelectShop(shop); });
        dots.push({ shop, marker });
    }
    // Grouped dots stack above single ones, so their count stays readable
    return createShopDotGroups(map, { dots, layer, onOpenGroup, size: dotSize, modifier: options.groupModifier, zIndexOffset: Z_GROUP_DOT });
}

/**
 * Marker sizes follow the zoom: set to the target size when a zoom animation
 * starts, so CSS animates the size alongside the map. Continuous zooms (pinch)
 * fire 'zoom' every frame; restyling ~1000 markers each time is costly, so
 * the size only updates once it changed noticeably.
 * @param map - Shop map
 * @param container - Element that carries `--marker-scale`
 * @returns Function that sets the size for a zoom
 */
function bindMarkerScale(map: L.Map, container: HTMLElement): (zoom: number) => void {
    let markerScale = 0;
    const setMarkerScale = (zoom: number): void => {
        const scale = getMarkerScale(zoom);
        if (Math.abs(scale - markerScale) < MARKER_SCALE_STEP) { return; }
        markerScale = scale;
        container.style.setProperty('--marker-scale', scale.toFixed(3));
    };
    map.on('zoomanim', (event: L.ZoomAnimEvent) => { setMarkerScale(event.zoom); });
    map.on('zoom', () => { setMarkerScale(map.getZoom()); });
    return setMarkerScale;
}

/**
 * Add the shop dots and the pin to a shop map.
 * @param map - Shop map
 * @param options - Container, shops, world and the selected shop
 * @returns Pin, selection and a refresh function
 */
export function createShopMapMarkers<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): ShopMapMarkers<S> {
    const { container, center } = options;
    const setMarkerScale = bindMarkerScale(map, container);
    const groups = addShopDots(map, options);
    map.on('moveend', groups.update);
    const toLatLng = (shop: S): L.LatLngLiteral => toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);

    const pin = leaflet().marker(options.selected ? toLatLng(options.selected) : [0, 0], {
        icon: leaflet().divIcon({
            className: 'leaflet-pin-marker',
            html: '<span class="pin-dot"></span>',
            iconSize: [PIN_SIZE, PIN_SIZE],
            iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
        }),
        interactive: false,
        zIndexOffset: Z_SELECTED_SHOP,
        opacity: options.selected ? 1 : 0,
    }).addTo(map);
    groups.setSelected(options.selected);

    const updateZoomClass = (): void => { container.classList.toggle('zoomed-out', map.getZoom() < ZOOMED_OUT_BELOW); };
    map.on('zoomend', updateZoomClass);

    return {
        pin,
        select(shop) {
            pin.setLatLng(toLatLng(shop));
            pin.setOpacity(1);
            groups.setSelected(shop);
        },
        deselect() {
            pin.setOpacity(0);
            groups.setSelected(undefined);
        },
        spread: groups.spread,
        spreadShops: groups.spreadShops,
        refresh() {
            setMarkerScale(map.getZoom());
            groups.update();
            updateZoomClass();
        },
    };
}
