/**
 * Markers on the shop map: a dot for every shop, the pin on the selected
 * shop, and marker sizes that follow the zoom.
 *
 * @module map/shop-map-markers
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import { isAdminShop, type ShopLocation } from '../search/shop-filter.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale, getWorldId, toLeafletCoordsRelative } from './map-math.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Shop dot marker: a 16 px click area with the dot drawn inside it */
const SHOP_DOT_ICON_SIZE = 16;
/** Stacking: shop dots below players, the selected shop above everything */
const Z_SHOP_DOT = -10_000;
const Z_SELECTED_SHOP = 10_000;
/** Smallest marker size change worth restyling all markers for */
const MARKER_SCALE_STEP = 0.04;
/** Shop dots are on the map within this much of the view around it (1 = one view width on each side) */
const SHOP_DOT_VIEW_PADDING = 1;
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
    /** Where the pin starts */
    readonly pin: L.LatLngLiteral;
    /** Shops to show as clickable dots */
    readonly shops: readonly S[];
    /** A modifier for a shop's dot, e.g. its deal on the results map (`shop-dot-marker--good`) */
    readonly dotModifier?: (shop: S) => string;
    /** Called when a shop dot is clicked */
    readonly onSelectShop: (shop: S) => void;
}

/** Public API */
export interface ShopMapMarkers {
    /** Pin on the selected shop */
    readonly pin: L.Marker;
    /** Bring dots, marker size and zoom class up to date with the view (after setting it) */
    refresh: () => void;
}

/**
 * Create a clickable dot for every shop in this world; hovering shows the
 * shop's name. Dots are black-and-white so they don't compete with the
 * selected shop (blue) or players (green, orange); on the results map a
 * modifier gives them their deal's colour. They are map markers, so
 * they move with the zoom animation and scale with `--marker-scale`.
 * Only the dots in and around the view are on the map; the returned function
 * updates that set (call it after every pan and zoom), which keeps pans and
 * zoom animations light.
 * @param map - Shop map
 * @param options - Shops, world and click handler
 * @returns Function that adds and removes dots for the current view
 */
function addShopDots<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): () => void {
    const { shops, worldId, center, onSelectShop } = options;
    const half = SHOP_DOT_ICON_SIZE / 2;
    const icons = new Map<string, L.DivIcon>();
    const iconFor = (shop: S): L.DivIcon => {
        const modifier = options.dotModifier?.(shop) ?? '';
        let icon = icons.get(modifier);
        if (!icon) {
            icon = leaflet().divIcon({
                className: modifier ? `shop-dot-marker shop-dot-marker--${modifier}` : 'shop-dot-marker',
                html: '<span class="shop-dot"></span>',
                iconSize: [SHOP_DOT_ICON_SIZE, SHOP_DOT_ICON_SIZE],
                iconAnchor: [half, half],
            });
            icons.set(modifier, icon);
        }
        return icon;
    };
    const layer = leaflet().layerGroup().addTo(map);
    const markers: L.Marker[] = [];
    for (const shop of shops) {
        if (getWorldId(shop.world) !== worldId) { continue; }
        const { lat, lng } = toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
        const name = shop.shopName ?? shop.shopOwner ?? 'Shop';
        const ownerName = isAdminShop(shop) ? 'admin shop' : shop.shopOwner;
        const owner = shop.shopName && shop.shopOwner ? ` · ${ownerName}` : '';
        markers.push(leaflet().marker([lat, lng], { icon: iconFor(shop), keyboard: false, zIndexOffset: Z_SHOP_DOT })
            // No trade count here: the pill's "All N trades" counts every shop with this name
            .bindTooltip(() => renderToElement(html`<strong>${name}</strong>${owner}`), {
                className: 'map-shop-tooltip',
                direction: 'top',
                offset: [0, -half],
            })
            .on('click', () => { onSelectShop(shop); }));
    }

    return () => {
        const area = map.getBounds().pad(SHOP_DOT_VIEW_PADDING);
        for (const marker of markers) {
            const wanted = area.contains(marker.getLatLng());
            if (wanted === layer.hasLayer(marker)) { continue; }
            if (wanted) { layer.addLayer(marker); } else { layer.removeLayer(marker); }
        }
    };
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
 * @param options - Container, shops, world and pin position
 * @returns Pin and a refresh function
 */
export function createShopMapMarkers<S extends ShopLocation>(map: L.Map, options: ShopMapMarkersOptions<S>): ShopMapMarkers {
    const { container } = options;
    const setMarkerScale = bindMarkerScale(map, container);
    const updateShopDots = addShopDots(map, options);
    map.on('moveend', updateShopDots);

    const pin = leaflet().marker(options.pin, {
        icon: leaflet().divIcon({
            className: 'leaflet-pin-marker',
            html: '<span class="pin-dot"></span>',
            iconSize: [PIN_SIZE, PIN_SIZE],
            iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
        }),
        interactive: false,
        zIndexOffset: Z_SELECTED_SHOP,
    }).addTo(map);

    const updateZoomClass = (): void => { container.classList.toggle('zoomed-out', map.getZoom() < ZOOMED_OUT_BELOW); };
    map.on('zoomend', updateZoomClass);

    return {
        pin,
        refresh() {
            setMarkerScale(map.getZoom());
            updateShopDots();
            updateZoomClass();
        },
    };
}
