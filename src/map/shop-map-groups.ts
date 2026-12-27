/**
 * The shop dots of the results map (ADR-043, ADR-058): every shop's dot sits
 * on its own spot, at one size, and never moves, so zooming is smooth. Where
 * dots would overlap at the current zoom, only the best deal among them
 * shows (the lowest Deal %; the selected shop always), stacked: a second dot
 * peeks out behind it for the shops behind it (no count, which cluttered a
 * busy map); the others fade out, and fade in once the map is
 * zoomed in far enough to set them apart (collision hiding, as Mapbox and
 * Google Maps do with their symbols). Clicking a dot always selects its shop;
 * on a stacked dot the map also flies in (at most two zoom levels, so the player
 * keeps their bearings); shops that zooming can't set apart (one spot, or
 * zoomed in as far as it goes for this) are listed to pick from.
 *
 * @module map/shop-map-groups
 */

import type * as L from 'leaflet';
import { html, type TemplateResult } from 'lit-html';

import { shouldDisableAnimations } from '../rendering/animations.js';
import { renderToElement } from '../rendering/render.js';
import type { ShopLocation } from '../search/shop-filter.js';
import { groupNearby } from './dot-groups.js';
import { leaflet } from './leaflet.js';

/** Dots whose centres are closer than this (pixels) would overlap: a dot is 12 px across, with room for its stack */
const COLLIDE_PX = 18;
/** Share of the map's width kept free on each side when zooming in on hidden shops */
const ZOOM_IN_PADDING = 0.1;
/** The most a click on a stacked dot zooms in: two levels (four times closer), so the player keeps their bearings */
const GROUP_ZOOM_STEP = 2;
/** The deepest a click on a stacked dot zooms in: 16 pixels a block; closer shops are listed */
const GROUP_MAX_ZOOM = 4;
/** Zoom steps smaller than this set nothing apart: the shops are listed instead */
const MIN_ZOOM_STEP = 0.25;
/** Seconds the flight in takes */
const FLY_SECONDS = 0.6;
/** A hidden dot's class: faded out, not clickable */
const HIDDEN_DOT = 'shop-dot-marker--hidden';
/** How many dots hide behind a shown one (a data attribute on its marker), which then shows stacked */
const BEHIND = 'data-behind';

/** A shop with its own dot */
export interface ShopDot<S extends ShopLocation> {
    readonly shop: S;
    readonly marker: L.Marker;
}

/** How a clicked shop becomes the selected one */
export interface ShopSelection {
    /** Bring it into the middle; not when the map flies in on the shops behind its dot */
    readonly pan: boolean;
}

/** Options for {@link createShopDotGroups} */
export interface ShopDotGroupsOptions<S extends ShopLocation> {
    /** The shops' own dots, in the results' order */
    readonly dots: readonly ShopDot<S>[];
    /** Size of a dot's marker in pixels */
    readonly size: number;
    /** Markers whose centres are closer than this (pixels) would overlap; a shop dot's by default */
    readonly collide?: number;
    /** Which shop shows where dots overlap: the lowest number (the lowest Deal %); ties keep the results' order */
    readonly priority: (shop: S) => number;
    /** A shop's dot was clicked (with a "+N" too, before the map flies in), or the shop was picked from a list */
    readonly onSelectShop: (shop: S, selection: ShopSelection) => void;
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
 * Fly in on a marker and those behind it, or list them when zooming can't set them apart
 * @param map - Results map
 * @param group - The shown item first, then those behind it
 * @param options - Size and click handler
 */
export function openDotGroup<S extends ShopLocation>(
    map: L.Map,
    group: readonly { readonly shop: S; readonly latLng: L.LatLngExpression }[],
    options: Pick<ShopDotGroupsOptions<S>, 'size' | 'onSelectShop'>,
): void {
    const bounds = leaflet().latLngBounds(group.map(({ latLng }) => latLng));
    const side = map.getSize().x * ZOOM_IN_PADDING * 2;
    const now = map.getZoom();
    const zoom = Math.min(map.getBoundsZoom(bounds, false, leaflet().point(side, side)), now + GROUP_ZOOM_STEP, GROUP_MAX_ZOOM, map.getMaxZoom());
    if (zoom - now < MIN_ZOOM_STEP) {
        listShops(map, group.map(({ shop }) => shop), bounds.getCenter(), options);
        return;
    }
    flyMapTo(map, bounds.getCenter(), zoom);
}

/**
 * Fly to a map's view, animated unless animations are off
 * @param map - The map
 * @param center - Where to
 * @param zoom - At what zoom
 */
export function flyMapTo(map: L.Map, center: L.LatLngExpression, zoom: number): void {
    map.flyTo(center, zoom, { animate: !shouldDisableAnimations(), duration: FLY_SECONDS });
}

/**
 * List shops in a popup to pick one from: those zooming can't set apart
 * @param map - Results map
 * @param shops - The shops
 * @param at - Where they are
 * @param options - Dot size and what picking does
 */
function listShops<S extends ShopLocation>(map: L.Map, shops: readonly S[], at: L.LatLng, options: Pick<ShopDotGroupsOptions<S>, 'size' | 'onSelectShop'>): void {
    const pick = (shop: S): void => {
        map.closePopup();
        options.onSelectShop(shop, { pan: true });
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
 * Show a dot, stacked when shops hide behind it
 * @param dot - The dot
 * @param behind - How many
 */
function showDot<S extends ShopLocation>(dot: ShopDot<S>, behind: number): void {
    const element = dot.marker.getElement();
    if (!element) { return; }
    element.classList.remove(HIDDEN_DOT);
    const count = behind > 0 ? String(behind) : undefined;
    // Only what changed: a zoom sorts out every dot
    if ((element.getAttribute(BEHIND) ?? undefined) === count) { return; }
    if (count === undefined) {
        element.removeAttribute(BEHIND);
        return;
    }
    element.setAttribute(BEHIND, count);
}

/**
 * Hide a dot behind a shown one
 * @param dot - The dot
 */
function hideDot<S extends ShopLocation>(dot: ShopDot<S>): void {
    const element = dot.marker.getElement();
    element?.classList.add(HIDDEN_DOT);
    element?.removeAttribute(BEHIND);
}

/** The dots of a map */
export interface ShopDotGroups<S extends ShopLocation> {
    /** Bring the dots up to date with the zoom; `always` sorts them out at the same zoom too (the map's first view: its first moveend comes before the dots are drawn) */
    readonly update: (always?: boolean) => void;
    /** The selected shop always shows; undefined for none */
    readonly setSelected: (shop: S | undefined) => void;
}

/**
 * Show the shops' dots, hiding those that would overlap a better one at
 * the current zoom. They are sorted out again when the zoom or the selected
 * shop changes; pans keep them.
 * @param map - Results map
 * @param options - Dots, size, which shows first, and what clicks do
 * @returns Functions that sort the dots out again
 */
export function createShopDotGroups<S extends ShopLocation>(map: L.Map, options: ShopDotGroupsOptions<S>): ShopDotGroups<S> {
    const { dots } = options;
    let shownAt: number | undefined;
    let selected: S | undefined;
    /** The dots hidden behind each shown one */
    let behind = new Map<ShopDot<S>, readonly ShopDot<S>[]>();

    const ranked = (): ShopDot<S>[] => dots
        .map((dot, index) => ({ dot, index, rank: dot.shop === selected ? Number.NEGATIVE_INFINITY : options.priority(dot.shop) }))
        .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
        .map(({ dot }) => dot);

    const sortOut = (zoom: number): void => {
        shownAt = zoom;
        behind = new Map();
        for (const { items } of groupNearby(ranked(), dot => map.project(dot.marker.getLatLng(), zoom), options.collide ?? COLLIDE_PX)) {
            const [first, ...rest] = items;
            if (!first) { continue; }
            showDot(first, rest.length);
            behind.set(first, rest);
            for (const dot of rest) { hideDot(dot); }
        }
    };

    for (const dot of dots) {
        dot.marker.on('click', () => {
            // Read before the selection sorts the dots out again
            const hidden = behind.get(dot) ?? [];
            // The dot is its shop's own, "+N" or not: the press selects it, so the card never describes another shop
            options.onSelectShop(dot.shop, { pan: hidden.length === 0 });
            if (hidden.length > 0) {
                openDotGroup(map, [dot, ...hidden].map(item => ({ shop: item.shop, latLng: item.marker.getLatLng() })), options);
            }
        });
    }

    return {
        update(always = false) {
            const zoom = map.getZoom();
            if (always || zoom !== shownAt) { sortOut(zoom); }
        },
        setSelected(shop) {
            if (shop === selected) { return; }
            selected = shop;
            if (shownAt !== undefined) { sortOut(shownAt); }
        },
    };
}
