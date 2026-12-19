/**
 * Grouped shop dots on the results map (ADR-043, ADR-058): dots that would
 * overlap at the current zoom are drawn as one dot with a count, coloured by
 * the best deal among them. Clicking a small group (a handful of shops)
 * spreads its shops in one fan around their spot, each with a line to where
 * it is, to pick one; the fan stays while zooming in (laid out again for the
 * shops still overlapping) and closes when zooming out past it. Clicking a
 * larger group flies in (at most two zoom levels, so the player keeps their
 * bearings), where it splits into smaller groups.
 *
 * @module map/shop-map-groups
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { shouldDisableAnimations } from '../rendering/animations.js';
import { renderToElement } from '../rendering/render.js';
import type { ShopLocation } from '../search/shop-filter.js';
import { groupNearby, type PixelPoint, spreadAround } from './dot-groups.js';
import { leaflet } from './leaflet.js';
import { getMarkerScale } from './map-math.js';

/** Dots closer than this (in pixels, at marker scale 1) are drawn as one */
const GROUP_DISTANCE_PX = 16;
/** Share of the map's width kept free on each side when zooming in on a group */
const ZOOM_IN_PADDING = 0.1;
/** The most a group's click zooms in: two levels (four times closer), so the player keeps their bearings */
const GROUP_ZOOM_STEP = 2;
/** The deepest a group zooms in: 16 pixels a block (the map's own maximum, 64, shows a few blocks) */
const GROUP_MAX_ZOOM = 4;
/** Zoom steps smaller than this aren't worth a flight: the group spreads where it is */
const MIN_ZOOM_STEP = 0.25;
/** The most shops a click spreads in a fan: a larger group flies in instead, to split */
const MAX_SPREAD = 8;
/** Seconds the flight to a group takes */
const FLY_SECONDS = 0.6;
/** Pixels between spread dots (at marker scale 1), and the spread's smallest radius */
const SPREAD_SPACING_PX = 30;
const SPREAD_MIN_RADIUS_PX = 34;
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
    /** A group was clicked, before the map moves (the Map view makes it a step Back undoes): the shops it spreads, none when it flies in */
    readonly onOpenGroup?: ((spread: readonly S[]) => void) | undefined;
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

/** Where spread dots are drawn, and where their shops are */
interface SpreadContext<S extends ShopLocation> {
    readonly map: L.Map;
    readonly layer: L.LayerGroup;
    readonly home: (dot: ShopDot<S>) => L.LatLng;
}

/**
 * Draw a group's dots spread around the middle of their spots, each with a line to its shop, a hub on the middle
 * @param context - Map, layer and where each dot's shop is
 * @param group - The dots
 * @param zoom - The zoom they are spread at
 */
function drawSpread<S extends ShopLocation>(context: SpreadContext<S>, group: readonly ShopDot<S>[], zoom: number): void {
    const { map, layer, home } = context;
    const points = group.map(dot => map.project(home(dot), zoom));
    const middle: PixelPoint = { x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length };
    const scale = Math.max(1, getMarkerScale(zoom));
    const places = spreadAround(middle, group.length, SPREAD_SPACING_PX * scale, SPREAD_MIN_RADIUS_PX * scale);
    layer.addLayer(leaflet().circleMarker(map.unproject(leaflet().point(middle.x, middle.y), zoom), { radius: 3, className: 'shop-spread-hub', interactive: false }));
    for (const [index, dot] of group.entries()) {
        const place = places[index] ?? middle;
        const at = map.unproject(leaflet().point(place.x, place.y), zoom);
        layer.addLayer(leaflet().polyline([home(dot), at], { className: 'shop-spread-line', interactive: false }));
        dot.marker.setLatLng(at);
        layer.addLayer(dot.marker);
        dot.marker.getElement()?.classList.add('shop-dot-marker--spread');
    }
}

/** The grouped dots of a map */
export interface ShopDotGroups<S extends ShopLocation> {
    /** Bring the groups up to date with the zoom */
    readonly update: () => void;
    /** Keep a shop (the selected one) out of the groups, with a dot of its own; undefined for none */
    readonly setSelected: (shop: S | undefined) => void;
    /** Spread these shops around their spots at the current zoom (none: close the spread) */
    readonly spread: (shops: readonly S[]) => void;
    /** The shops spread now */
    readonly spreadShops: () => readonly S[];
}

/** Where the dots were spread, and at what zoom */
interface Spread<S> {
    readonly shops: ReadonlySet<S>;
    readonly zoom: number;
}

/**
 * Draw the shops' dots, grouping the ones that would overlap. They regroup
 * when the zoom or the selected shop changes; pans keep the groups. The
 * selected shop stands alone under its pin: no group counts it, and it
 * leaves a spread.
 * @param map - Results map
 * @param options - Dots, layer, size, colour and picking
 * @returns Functions that regroup the dots
 */
export function createShopDotGroups<S extends ShopLocation>(map: L.Map, options: ShopDotGroupsOptions<S>): ShopDotGroups<S> {
    const { dots, layer } = options;
    // Where each dot's shop is: a spread moves the dot, never the shop
    const homes = new Map(dots.map(dot => [dot, dot.marker.getLatLng()]));
    const home = (dot: ShopDot<S>): L.LatLng => homes.get(dot) ?? dot.marker.getLatLng();
    let groupedAt: number | undefined;
    let selected: S | undefined;
    let spread: Spread<S> | undefined;

    const groupsOf = (some: readonly ShopDot<S>[], zoom: number): ReturnType<typeof groupNearby<ShopDot<S>>> =>
        groupNearby(some, dot => map.project(home(dot), zoom), distanceAt(zoom));

    const regroup = (zoom: number): void => {
        groupedAt = zoom;
        // Zoomed out past the fan: its shops group again
        if (spread && zoom < spread.zoom - MIN_ZOOM_STEP) { spread = undefined; }
        layer.clearLayers();
        for (const dot of dots) {
            dot.marker.setLatLng(home(dot));
            dot.marker.getElement()?.classList.remove('shop-dot-marker--spread');
        }
        const own = dots.find(({ shop }) => shop === selected);
        if (own) { layer.addLayer(own.marker); }
        const spreading = dots.filter(({ shop }) => shop !== selected && spread?.shops.has(shop) === true);
        const others = dots.filter(dot => dot.shop !== selected && !spreading.includes(dot));
        for (const { items } of groupsOf(others, zoom)) {
            const [first] = items;
            if (items.length === 1 && first) {
                layer.addLayer(first.marker);
            } else {
                layer.addLayer(createGroupMarker(map, items, options, () => { openGroup(items); }));
            }
        }
        // One fan for those still overlapping (fans never overlap each other); those apart sit on their spots
        const apart = groupsOf(spreading, zoom).filter(({ items }) => items.length === 1).flatMap(({ items }) => items);
        for (const dot of apart) { layer.addLayer(dot.marker); }
        const fanned = spreading.filter(dot => !apart.includes(dot));
        if (fanned.length > 0) { drawSpread({ map, layer, home }, fanned, zoom); }
    };

    const setSpread = (shops: readonly S[]): void => {
        const zoom = map.getZoom();
        spread = shops.length > 0 ? { shops: new Set(shops), zoom } : undefined;
        regroup(zoom);
    };

    /**
     * Spread a small group in a fan where it is (brought into view); fly in a little on a larger one, so it splits
     * @param group - The group's dots
     */
    function openGroup(group: readonly ShopDot<S>[]): void {
        const shops = group.map(({ shop }) => shop);
        const bounds = leaflet().latLngBounds(group.map(dot => home(dot)));
        const side = map.getSize().x * ZOOM_IN_PADDING * 2;
        const fit = map.getBoundsZoom(bounds, false, leaflet().point(side, side));
        const zoom = Math.max(map.getZoom(), Math.min(fit, map.getZoom() + GROUP_ZOOM_STEP, GROUP_MAX_ZOOM, map.getMaxZoom()));
        const flies = shops.length > MAX_SPREAD && zoom - map.getZoom() >= MIN_ZOOM_STEP;
        options.onOpenGroup?.(flies ? [] : shops);
        if (flies) {
            flyMapTo(map, bounds.getCenter(), zoom);
            return;
        }
        setSpread(shops);
        // The fan in view, with room around it
        const radius = (SPREAD_MIN_RADIUS_PX + SPREAD_SPACING_PX * 2) * Math.max(1, getMarkerScale(zoom));
        map.panInside(bounds.getCenter(), { padding: [radius, radius], animate: !shouldDisableAnimations() });
    }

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
        spread: setSpread,
        spreadShops: () => [...(spread?.shops ?? [])],
    };
}
