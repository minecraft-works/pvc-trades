/**
 * Grouped shop dots on the results map (ADR-043): dots that would overlap at
 * the current zoom are drawn as one dot with a count, coloured by the best
 * deal among them. Clicking it zooms in until they separate; shops that
 * never separate (the same spot, or the deepest zoom) are listed to pick from.
 *
 * @module map/shop-map-groups
 */

import type * as L from 'leaflet';
import { html, type TemplateResult } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import type { ShopLocation } from '../search/shop-filter.js';
import { groupNearby } from './dot-groups.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale } from './map-math.js';

/** Dots closer than this (in pixels, at marker scale 1) are drawn as one */
const GROUP_DISTANCE_PX = 16;
/** Share of the map's width kept free on each side when zooming in on a group */
const ZOOM_IN_PADDING = 0.1;
/** The deepest a group zooms in: 16 pixels a block, shops a few blocks apart plain to see; closer ones are listed (the map's own maximum, 64 pixels a block, shows a few blocks) */
const GROUP_MAX_ZOOM = 4;
/** Zoom steps smaller than this don't separate anything: list the shops instead */
const MIN_ZOOM_STEP = 0.25;
/** Most names a grouped dot's hover label lists */
const MAX_TOOLTIP_NAMES = 3;

/** A shop with its own dot */
export interface ShopDot<S extends ShopLocation> {
    readonly shop: S;
    readonly marker: L.Marker;
}

/** Options for {@link createShopDotGroups} */
export interface ShopDotGroupsOptions<S extends ShopLocation> {
    /** The shops' own dots, in the results' order */
    readonly dots: readonly ShopDot<S>[];
    /** Layer the dots are drawn on */
    readonly layer: L.LayerGroup;
    /** Size of a dot's marker in pixels */
    readonly size: number;
    /** Modifier of a grouped dot, e.g. its best deal (`good`) */
    readonly modifier: (shops: readonly S[]) => string;
    /** Stacking of the dots */
    readonly zIndexOffset: number;
    /** Called when a shop is picked from a group's list */
    readonly onSelectShop: (shop: S) => void;
}

/**
 * A shop's name for the map
 * @param shop - Shop
 * @returns Its name, else its owner
 */
function shopLabel(shop: ShopLocation): string {
    return shop.shopName ?? shop.shopOwner ?? 'Shop';
}

/**
 * List a group's shops in a popup to pick one from
 * @param map - Results map
 * @param shops - The group's shops
 * @param at - Where the group is
 * @param options - Dot size and what picking does
 */
function listShops<S extends ShopLocation>(map: L.Map, shops: readonly S[], at: L.LatLng, options: ShopDotGroupsOptions<S>): void {
    const pick = (shop: S): void => {
        map.closePopup();
        options.onSelectShop(shop);
    };
    const pickButton = (shop: S): TemplateResult => html`<li>
        <button type="button" class="map-shop-group-pick" @click=${() => { pick(shop); }}>${shopLabel(shop)}</button>
    </li>`;
    const content = renderToElement(html`<ul class="map-shop-group-list">${shops.map(shop => pickButton(shop))}</ul>`);
    leaflet().popup({ className: 'map-shop-group-popup', closeButton: false, offset: [0, -options.size / 2] })
        .setLatLng(at)
        .setContent(content)
        .openOn(map);
}

/**
 * Zoom in until a group's shops separate, or list them when zooming can't
 * @param map - Results map
 * @param shops - The group's shops with their dots
 * @param options - Dot size and what picking does
 */
function openGroup<S extends ShopLocation>(map: L.Map, shops: readonly ShopDot<S>[], options: ShopDotGroupsOptions<S>): void {
    const bounds = leaflet().latLngBounds(shops.map(({ marker }) => marker.getLatLng()));
    const side = map.getSize().x * ZOOM_IN_PADDING * 2;
    const zoom = Math.min(map.getBoundsZoom(bounds, false, leaflet().point(side, side)), GROUP_MAX_ZOOM, map.getMaxZoom());
    if (zoom - map.getZoom() < MIN_ZOOM_STEP) {
        listShops(map, shops.map(({ shop }) => shop), bounds.getCenter(), options);
        return;
    }
    map.setView(bounds.getCenter(), zoom);
}

/**
 * A dot for several shops, with their count
 * @param map - Results map
 * @param group - The shops' dots, the first one placing the group
 * @param options - Size, colour, stacking and picking
 * @returns The grouped dot
 */
function createGroupMarker<S extends ShopLocation>(map: L.Map, group: readonly ShopDot<S>[], options: ShopDotGroupsOptions<S>): L.Marker {
    const shops = group.map(({ shop }) => shop);
    const modifier = options.modifier(shops);
    const { size } = options;
    const names = shops.slice(0, MAX_TOOLTIP_NAMES).map(shop => shopLabel(shop)).join(', ');
    const more = shops.length > MAX_TOOLTIP_NAMES ? ', …' : '';
    const at = group[0]?.marker.getLatLng() ?? map.getCenter();
    const toneClass = modifier ? ` shop-dot-marker--${modifier}` : '';
    return leaflet().marker(at, {
        icon: leaflet().divIcon({
            className: `shop-dot-marker shop-dot-marker--group${toneClass}`,
            html: renderToElement(html`<span class="shop-dot"><span class="shop-dot-count">${shops.length}</span></span>`),
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
        }),
        keyboard: false,
        zIndexOffset: options.zIndexOffset,
    })
        .bindTooltip(() => renderToElement(html`<strong>${shops.length} shops</strong> · ${names}${more}`), {
            className: 'map-shop-tooltip',
            direction: 'top',
            offset: [0, -size / 2],
        })
        .on('click', () => { openGroup(map, group, options); });
}

/** The grouped dots of a map */
export interface ShopDotGroups<S extends ShopLocation> {
    /** Bring the groups up to date with the zoom */
    readonly update: () => void;
    /** Keep a shop (the selected one) out of the groups, with a dot of its own; undefined for none */
    readonly setSelected: (shop: S | undefined) => void;
}

/**
 * Draw the shops' dots, grouping the ones that would overlap. They regroup
 * when the zoom or the selected shop changes; pans keep the groups. The
 * selected shop stands alone under its pin: no group counts it.
 * @param map - Results map
 * @param options - Dots, layer, size, colour and picking
 * @returns Functions that regroup the dots
 */
export function createShopDotGroups<S extends ShopLocation>(map: L.Map, options: ShopDotGroupsOptions<S>): ShopDotGroups<S> {
    const { dots, layer } = options;
    let groupedAt: number | undefined;
    let selected: S | undefined;

    const regroup = (zoom: number): void => {
        groupedAt = zoom;
        // The results map draws its dots at least full size (styles/map-dialog.css)
        const distance = GROUP_DISTANCE_PX * Math.max(1, getMarkerScale(zoom));
        const others = dots.filter(({ shop }) => shop !== selected);
        const groups = groupNearby(others, ({ marker }) => map.project(marker.getLatLng(), zoom), distance);
        layer.clearLayers();
        const own = dots.find(({ shop }) => shop === selected);
        if (own) { layer.addLayer(own.marker); }
        for (const { items } of groups) {
            const [first] = items;
            if (items.length === 1 && first) {
                layer.addLayer(first.marker);
            } else {
                layer.addLayer(createGroupMarker(map, items, options));
            }
        }
    };

    return {
        update() {
            const zoom = map.getZoom();
            if (zoom !== groupedAt) { regroup(zoom); }
        },
        setSelected(shop) {
            if (shop === selected) { return; }
            selected = shop;
            if (groupedAt !== undefined) { regroup(groupedAt); }
        },
    };
}
