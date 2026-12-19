/**
 * The shop dots of the results map (ADR-043, ADR-058). Far out, dots that
 * would overlap are drawn as one dot with a count, coloured by the best deal
 * among them; clicking it flies in (at most two zoom levels, so the player
 * keeps their bearings). From {@link DECLUTTER_ZOOM} on there are no groups:
 * every shop has its dot, set apart where they would overlap
 * (map/declutter.ts), each moved dot with a line back to its spot and a small
 * hub on the spot, the lines never crossing. The selected shop stays on its
 * spot, under its pin; the others make room.
 *
 * @module map/shop-map-groups
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { shouldDisableAnimations } from '../rendering/animations.js';
import { renderToElement } from '../rendering/render.js';
import type { ShopLocation } from '../search/shop-filter.js';
import { declutter } from './declutter.js';
import { groupNearby } from './dot-groups.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale } from './map-math.js';

/** Dots closer than this (in pixels, at marker scale 1) are drawn as one */
const GROUP_DISTANCE_PX = 16;
/** From this zoom on (1 pixel a block) every shop has its own dot, set apart where they would overlap */
const DECLUTTER_ZOOM = 0;
/** Least distance between set-apart dots' centres (pixels, at marker scale 1): a dot is 16 px across */
const DOT_SPACING_PX = 20;
/** A dot moved less than this (pixels) needs no line back to its spot */
const MOVED_PX = 2;
/** Share of the map's width kept free on each side when zooming in on a group */
const ZOOM_IN_PADDING = 0.1;
/** The most a group's click zooms in: two levels (four times closer), so the player keeps their bearings */
const GROUP_ZOOM_STEP = 2;
/** The least a group's click zooms in */
const MIN_ZOOM_STEP = 0.25;
/** Seconds the flight to a group takes */
const FLY_SECONDS = 0.6;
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
    /** A group was clicked, before the map flies in (the Map view makes it a step Back undoes) */
    readonly onOpenGroup?: (() => void) | undefined;
}

/**
 * How close dots are drawn as one at a zoom: the results map draws its dots at least full size (styles/map-dialog.css)
 * @param zoom - The zoom
 * @returns The distance in pixels
 */
function distanceAt(zoom: number): number {
    return GROUP_DISTANCE_PX * Math.max(1, getMarkerScale(zoom));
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
 * Fly to a map's view, animated unless animations are off
 * @param map - The map
 * @param center - Where to
 * @param zoom - At what zoom
 */
export function flyMapTo(map: L.Map, center: L.LatLngExpression, zoom: number): void {
    map.flyTo(center, zoom, { animate: !shouldDisableAnimations(), duration: FLY_SECONDS });
}

/**
 * A dot for several shops, with their count
 * @param map - Results map
 * @param group - The shops' dots, the first one placing the group
 * @param options - Size, colour and stacking
 * @param open - What a click does
 * @returns The grouped dot
 */
function createGroupMarker<S extends ShopLocation>(map: L.Map, group: readonly ShopDot<S>[], options: ShopDotGroupsOptions<S>, open: () => void): L.Marker {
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
        .on('click', open);
}

/** The dots of a map */
export interface ShopDotGroups<S extends ShopLocation> {
    /** Bring the dots up to date with the zoom */
    readonly update: () => void;
    /** Keep a shop (the selected one) on its spot, out of any group; undefined for none */
    readonly setSelected: (shop: S | undefined) => void;
}

/** Where the dots are drawn, and where their shops are */
interface DrawContext<S extends ShopLocation> {
    readonly map: L.Map;
    readonly layer: L.LayerGroup;
    readonly home: (dot: ShopDot<S>) => L.LatLng;
}

/**
 * Draw every dot, set apart where they would overlap: a moved dot gets a line back to its spot, and the spot a hub
 * @param context - Map, layer and where each dot's shop is
 * @param dots - The dots
 * @param selected - The selected shop: it stays on its spot
 * @param zoom - The zoom
 */
function drawApart<S extends ShopLocation>(context: DrawContext<S>, dots: readonly ShopDot<S>[], selected: S | undefined, zoom: number): void {
    const { map, layer, home } = context;
    const anchors = dots.map(dot => map.project(home(dot), zoom));
    const places = declutter(anchors.map((anchor, index) => ({ anchor, fixed: dots[index]?.shop === selected })), DOT_SPACING_PX * Math.max(1, getMarkerScale(zoom)));
    const hubs = new Set<string>();
    for (const [index, dot] of dots.entries()) {
        const anchor = anchors[index];
        const place = places[index];
        if (anchor && place && Math.hypot(place.x - anchor.x, place.y - anchor.y) > MOVED_PX) {
            const at = map.unproject(leaflet().point(place.x, place.y), zoom);
            layer.addLayer(leaflet().polyline([home(dot), at], { className: 'shop-leader-line', interactive: false }));
            const spot = `${String(Math.round(anchor.x))},${String(Math.round(anchor.y))}`;
            if (!hubs.has(spot)) {
                hubs.add(spot);
                layer.addLayer(leaflet().circleMarker(home(dot), { radius: 2.5, className: 'shop-leader-hub', interactive: false }));
            }
            dot.marker.setLatLng(at);
        }
        layer.addLayer(dot.marker);
    }
}

/**
 * Draw the shops' dots: grouped far out, set apart close in. They are drawn
 * again when the zoom or the selected shop changes; pans keep them. The
 * selected shop stands alone under its pin: no group counts it.
 * @param map - Results map
 * @param options - Dots, layer, size, colour and what a group's click tells
 * @returns Functions that draw the dots again
 */
export function createShopDotGroups<S extends ShopLocation>(map: L.Map, options: ShopDotGroupsOptions<S>): ShopDotGroups<S> {
    const { dots, layer } = options;
    // Where each dot's shop is: setting dots apart moves the dot, never the shop
    const homes = new Map(dots.map(dot => [dot, dot.marker.getLatLng()]));
    const home = (dot: ShopDot<S>): L.LatLng => homes.get(dot) ?? dot.marker.getLatLng();
    let drawnAt: number | undefined;
    let selected: S | undefined;

    const draw = (zoom: number): void => {
        drawnAt = zoom;
        layer.clearLayers();
        for (const dot of dots) { dot.marker.setLatLng(home(dot)); }
        if (zoom >= DECLUTTER_ZOOM) {
            drawApart({ map, layer, home }, dots, selected, zoom);
            return;
        }
        const own = dots.find(({ shop }) => shop === selected);
        if (own) { layer.addLayer(own.marker); }
        const others = dots.filter(dot => dot.shop !== selected);
        for (const { items } of groupNearby(others, dot => map.project(home(dot), zoom), distanceAt(zoom))) {
            const [first] = items;
            if (items.length === 1 && first) {
                layer.addLayer(first.marker);
            } else {
                layer.addLayer(createGroupMarker(map, items, options, () => { openGroup(items); }));
            }
        }
    };

    /**
     * Fly in on a group: at most two zoom levels, and no further than where every shop has its dot
     * @param group - The group's dots
     */
    function openGroup(group: readonly ShopDot<S>[]): void {
        options.onOpenGroup?.();
        const bounds = leaflet().latLngBounds(group.map(dot => home(dot)));
        const side = map.getSize().x * ZOOM_IN_PADDING * 2;
        const fit = map.getBoundsZoom(bounds, false, leaflet().point(side, side));
        const now = map.getZoom();
        const zoom = Math.max(now + MIN_ZOOM_STEP, Math.min(fit, now + GROUP_ZOOM_STEP, DECLUTTER_ZOOM, map.getMaxZoom()));
        flyMapTo(map, bounds.getCenter(), zoom);
    }

    return {
        update() {
            const zoom = map.getZoom();
            if (zoom !== drawnAt) { draw(zoom); }
        },
        setSelected(shop) {
            if (shop === selected) { return; }
            selected = shop;
            if (drawnAt !== undefined) { draw(drawnAt); }
        },
    };
}