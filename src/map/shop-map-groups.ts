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
import { type DotGroup, groupNearby } from './dot-groups.js';
import { leaflet } from './leaflet.js';
import { expandGridOffsets, expandZoomTarget, SHOP_EXPAND_MIN_ZOOM } from './placed-expand.js';

/** Dots whose centres are closer than this (pixels) would overlap: a dot is 12 px across, with room for its stack */
const COLLIDE_PX = 18;
/** Centre-to-centre spacing between expanded shop dots when zoomed in */
const SHOP_EXPAND_STEP_PX = 20;
/** Share of the map's width kept free on each side when zooming in on hidden shops */
const ZOOM_IN_PADDING = 0.1;
/** Seconds the flight in takes */
const FLY_SECONDS = 0.6;
/** How far past the map's edges a shop dot is attached ahead, as a share of the map */
const DRAW_AHEAD = 0.25;
/** How many dots hide behind a shown one (a data attribute on its marker), which then shows stacked */
const BEHIND = 'data-behind';

/** A shop with its own lazily created dot marker */
export interface ShopDot<S extends ShopLocation> {
    readonly shop: S;
    readonly latLng: L.LatLng;
    readonly createMarker: () => L.Marker;
    marker: L.Marker | undefined;
}

/** How a clicked shop becomes the selected one */
export interface ShopSelection {
    /** Bring it into the middle; not when the map flies in on the shops behind its dot */
    readonly pan: boolean;
}

/** Options for {@link createShopDotGroups} */
export interface ShopDotGroupsOptions<S extends ShopLocation> {
    /** Layer group that holds currently attached dot markers */
    readonly layer: L.LayerGroup;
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
    options: Pick<ShopDotGroupsOptions<S>, 'size' | 'onSelectShop'> & { readonly expandZoom?: number },
): void {
    const bounds = leaflet().latLngBounds(group.map(({ latLng }) => latLng));
    const side = map.getSize().x * ZOOM_IN_PADDING * 2;
    const zoom = expandZoomTarget(
        map.getZoom(),
        map.getBoundsZoom(bounds, false, leaflet().point(side, side)),
        options.expandZoom ?? SHOP_EXPAND_MIN_ZOOM,
        map.getMaxZoom(),
    );
    if (zoom === undefined) {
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
 * Update the stacked attribute on an attached dot's DOM element
 * @param element - Marker DOM element
 * @param behindCount - How many shops hide behind this dot
 */
function syncDotBehind(element: HTMLElement | undefined, behindCount: number): void {
    if (!element) { return; }
    const count = behindCount > 0 ? String(behindCount) : undefined;
    if ((element.getAttribute(BEHIND) ?? undefined) === count) { return; }
    if (count === undefined) {
        element.removeAttribute(BEHIND);
        return;
    }
    element.setAttribute(BEHIND, count);
}

/** The dots of a map */
export interface ShopDotGroups<S extends ShopLocation> {
    /** Bring the dots up to date with the zoom and viewport; `always` sorts them out at the same zoom too */
    readonly update: (always?: boolean) => void;
    /** The selected shop always shows; undefined for none */
    readonly setSelected: (shop: S | undefined) => void;
    /** Current displayed position of a shop's dot (expanded grid slot when expanded, true position otherwise) */
    readonly positionOf: (shop: S) => L.LatLng | undefined;
    /** Look up the shop represented by an attached marker DOM element */
    readonly shopOf: (element: Element) => S | undefined;
}

/** One dot currently shown on the map: its display coordinates and any dots hidden behind it */
interface VisibleDot<S extends ShopLocation> {
    readonly displayLatLng: L.LatLng;
    readonly behind: readonly ShopDot<S>[];
}

/**
 * Expand one overlapping group of shop dots into a centered grid around its anchor
 * @param map - Results map
 * @param group - Overlapping dots and their anchor pixel
 * @param zoom - Current map zoom
 * @param visible - Output map of visible dots
 * @param displayed - Output map of each shown shop to its displayed LatLng
 */
function expandDotGroup<S extends ShopLocation>(
    map: L.Map,
    group: DotGroup<ShopDot<S>>,
    zoom: number,
    visible: Map<ShopDot<S>, VisibleDot<S>>,
    displayed: Map<S, L.LatLng>,
): void {
    const slots = expandGridOffsets(group.items.length, SHOP_EXPAND_STEP_PX);
    for (const [index, slot] of slots.entries()) {
        const dot = group.items[index];
        if (!dot) { continue; }
        const displayLatLng = map.unproject(leaflet().point(group.at.x + slot.dx, group.at.y + slot.dy), zoom);
        visible.set(dot, { displayLatLng, behind: slot.behind > 0 ? group.items.slice(slots.length) : [] });
        displayed.set(dot.shop, displayLatLng);
    }
}

/**
 * Resolve which shop dots show at a given zoom without touching the DOM
 * @param map - Results map
 * @param ordered - Dots in ranking order
 * @param zoom - Current map zoom
 * @param collide - Overlap distance in pixels
 * @returns Visible dots and displayed positions
 */
function layoutDots<S extends ShopLocation>(
    map: L.Map,
    ordered: readonly ShopDot<S>[],
    zoom: number,
    collide: number,
): { readonly visible: Map<ShopDot<S>, VisibleDot<S>>; readonly displayed: Map<S, L.LatLng> } {
    const visible = new Map<ShopDot<S>, VisibleDot<S>>();
    const displayed = new Map<S, L.LatLng>();
    const expand = zoom >= SHOP_EXPAND_MIN_ZOOM;
    for (const group of groupNearby(ordered, dot => map.project(dot.latLng, zoom), collide)) {
        const [first, ...rest] = group.items;
        if (!first) { continue; }
        if (rest.length === 0 || !expand) {
            visible.set(first, { displayLatLng: first.latLng, behind: rest });
            displayed.set(first.shop, first.latLng);
        } else {
            expandDotGroup(map, group, zoom, visible, displayed);
        }
    }
    return { visible, displayed };
}

/**
 * Lazily create a shop dot's Leaflet marker on first appearance in the viewport
 * @param dot - Shop dot record
 * @param onClick - Click handler reading current hidden group members
 * @returns The dot's Leaflet marker
 */
function ensureDotMarker<S extends ShopLocation>(dot: ShopDot<S>, onClick: () => void): L.Marker {
    if (dot.marker) { return dot.marker; }
    const marker = dot.createMarker();
    marker.on('click', onClick);
    dot.marker = marker;
    return marker;
}

/**
 * Virtualized shop dots (ADR-070): only visible group leaders (or expanded grid
 * slots when zoomed in to {@link SHOP_EXPAND_MIN_ZOOM}) inside the padded
 * viewport have Leaflet markers attached. Hidden and off-screen shops hold no
 * DOM nodes, keeping pan and zoom smooth even with thousands of shops.
 * @param map - Results map
 * @param options - Layer, dots, size, priority, and click handler
 * @returns Functions that keep the dots in sync with the map view
 */
export function createShopDotGroups<S extends ShopLocation>(map: L.Map, options: ShopDotGroupsOptions<S>): ShopDotGroups<S> {
    const { layer, dots } = options;
    const attached = new Set<ShopDot<S>>();
    const elementToShop = new WeakMap<Element, S>();
    let shownAt: number | undefined;
    let selected: S | undefined;
    let visible = new Map<ShopDot<S>, VisibleDot<S>>();
    let displayed = new Map<S, L.LatLng>();

    const ranked = (prioritizeSelected: boolean): ShopDot<S>[] => dots
        .map((dot, index) => ({ dot, index, rank: prioritizeSelected && dot.shop === selected ? Number.NEGATIVE_INFINITY : options.priority(dot.shop) }))
        .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
        .map(({ dot }) => dot);

    const onDotClick = (dot: ShopDot<S>): void => {
        const hidden = visible.get(dot)?.behind ?? [];
        options.onSelectShop(dot.shop, { pan: hidden.length === 0 });
        if (hidden.length > 0) {
            openDotGroup(map, [dot, ...hidden].map(item => ({ shop: item.shop, latLng: item.latLng })), options);
        }
    };

    const syncVisible = (): void => {
        const near = map.getBounds().pad(DRAW_AHEAD);
        for (const dot of attached) {
            const shown = visible.get(dot);
            if (!shown || !near.contains(shown.displayLatLng)) {
                if (dot.marker) { layer.removeLayer(dot.marker); }
                attached.delete(dot);
            }
        }
        for (const [dot, { displayLatLng, behind }] of visible) {
            if (!near.contains(displayLatLng)) { continue; }
            const marker = ensureDotMarker(dot, () => { onDotClick(dot); });
            if (!marker.getLatLng().equals(displayLatLng)) { marker.setLatLng(displayLatLng); }
            if (!attached.has(dot)) {
                layer.addLayer(marker);
                attached.add(dot);
            }
            const element = marker.getElement();
            if (element) { elementToShop.set(element, dot.shop); }
            syncDotBehind(element, behind.length);
        }
    };

    const sortOut = (zoom: number): void => {
        shownAt = zoom;
        ({ visible, displayed } = layoutDots(map, ranked(zoom < SHOP_EXPAND_MIN_ZOOM), zoom, options.collide ?? COLLIDE_PX));
        syncVisible();
    };

    return {
        update(always = false) {
            const zoom = map.getZoom();
            if (always || zoom !== shownAt) { sortOut(zoom); } else { syncVisible(); }
        },
        setSelected(shop) {
            if (shop === selected) { return; }
            selected = shop;
            if (shownAt !== undefined) { sortOut(shownAt); }
        },
        positionOf: shop => displayed.get(shop),
        shopOf: element => elementToShop.get(element),
    };
}
