/**
 * The results map's view (ADR-043): which world it opens on, where its
 * centre tile is, the Nearby circle and its origin, and fitting the shops
 * into the round map.
 *
 * @module map/results-map
 */

import type * as L from 'leaflet';

import { RESULTS_MAP, WORLDS } from '../constants.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { DistanceOrigin } from '../search/nearby.js';
import { getTileCoords } from '../tile-coords.js';
import type { DeviationResult, Trade } from '../types.js';
import { leaflet } from './leaflet.js';
import { getWorldDisplayName, getWorldId, isNether, toLeafletCoordsRelative } from './map-math.js';
import type { ResultShop } from './result-shops.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';

/** Share of the round map's width kept free around the fitted shops */
const FIT_PADDING = 0.18;

/** What the results map shows: the shops of the current results */
export interface ResultsMapView {
    /** The first shops in the results' order (`RESULTS_MAP.MAX_SHOPS`) */
    readonly shops: readonly ResultShop[];
    /** All shops in the results */
    readonly total: number;
    readonly getDeviation: (trade: Trade) => DeviationResult | undefined;
    /** Nearby's origin and radius while the filter is on */
    readonly nearby: { readonly origin: DistanceOrigin; readonly radius: number } | undefined;
}

/** The Nearby circle in one world's coordinates */
interface Circle {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
}

/**
 * The Nearby circle as the viewed world sees it (Nether: coordinates and radius ÷8)
 * @param view - Results map view
 * @param worldId - Viewed world
 * @returns The circle, or undefined without Nearby and in the End (no portal links it to the origin)
 */
function circleIn(view: ResultsMapView, worldId: string): Circle | undefined {
    if (!view.nearby || worldId === WORLDS.END) { return undefined; }
    const { origin, radius } = view.nearby;
    const { x, z } = toViewCoords(origin.x, origin.z, origin.world, worldId);
    return { x, z, radius: isNether(worldId) ? radius / WORLDS.NETHER_RATIO : radius };
}

/**
 * The tile the map's coordinates are relative to: the middle of the world's shops and the Nearby circle
 * @param view - Results map view
 * @param worldId - Viewed world
 * @returns Centre tile
 */
export function getResultsCenter(view: ResultsMapView, worldId: string): CenterTile {
    const xs: number[] = [];
    const zs: number[] = [];
    for (const shop of view.shops) {
        if (getWorldId(shop.world) === worldId) { xs.push(shop.x); zs.push(shop.z); }
    }
    const circle = circleIn(view, worldId);
    if (circle) { xs.push(circle.x - circle.radius, circle.x + circle.radius); zs.push(circle.z - circle.radius, circle.z + circle.radius); }
    const { tileX, tileZ } = getTileCoords(middleOf(xs), middleOf(zs), TILE_CONFIG.tileSize);
    return { tileX, tileZ };
}

/**
 * The middle of a range of coordinates
 * @param values - Coordinates
 * @returns Halfway between the smallest and largest; 0 for none
 */
function middleOf(values: readonly number[]): number {
    return values.length === 0 ? 0 : (Math.min(...values) + Math.max(...values)) / 2;
}

/**
 * Draw the Nearby circle and its origin (once the map has a view)
 * @param map - Results map
 * @param view - Results map view
 * @param worldId - Viewed world
 * @param center - Centre tile
 */
function addNearbyCircle(map: L.Map, view: ResultsMapView, worldId: string, center: CenterTile): void {
    const circle = circleIn(view, worldId);
    if (!circle || !view.nearby) { return; }
    const position = toLeafletCoordsRelative(circle.x, circle.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    leaflet().circle(position, { radius: circle.radius, className: 'results-map-radius', interactive: false }).addTo(map);
    const isMe = view.nearby.origin.kind !== 'spawn';
    leaflet().marker(position, {
        icon: leaflet().divIcon({ className: `results-map-origin${isMe ? ' results-map-origin--me' : ''}`, iconSize: [14, 14], iconAnchor: [7, 7] }),
        interactive: false,
        keyboard: false,
    }).addTo(map);
}

/**
 * Show the world's shops and the Nearby circle: fit them into the round map
 * @param map - Results map, sized
 * @param view - Results map view
 * @param worldId - Viewed world
 * @param center - Centre tile
 */
export function fitResults(map: L.Map, view: ResultsMapView, worldId: string, center: CenterTile): void {
    const toLatLng = (x: number, z: number): L.LatLngLiteral => toLeafletCoordsRelative(x, z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    const points = view.shops.filter(shop => getWorldId(shop.world) === worldId).map(shop => toLatLng(shop.x, shop.z));
    const circle = circleIn(view, worldId);
    if (circle) { points.push(toLatLng(circle.x - circle.radius, circle.z - circle.radius), toLatLng(circle.x + circle.radius, circle.z + circle.radius)); }
    const bounds = leaflet().latLngBounds(points);
    if (bounds.isValid()) {
        const padding = map.getSize().x * FIT_PADDING;
        map.fitBounds(bounds, { padding: [padding, padding], maxZoom: RESULTS_MAP.MAX_FIT_ZOOM, animate: false });
    } else {
        map.setView([0, 0], 0);
    }
    addNearbyCircle(map, view, worldId, center);
}

/**
 * The label under the results map
 * @param view - Results map view
 * @param worldId - Viewed world
 * @returns E.g. "Overworld: 12 shops" or "Overworld: 300 shops (the first 300 of 812)"
 */
export function describeResults(view: ResultsMapView, worldId: string): string {
    const count = view.shops.filter(shop => getWorldId(shop.world) === worldId).length;
    const capped = view.total > view.shops.length ? ` (the first ${String(view.shops.length)} of ${String(view.total)})` : '';
    return `${getWorldDisplayName(worldId)}: ${String(count)} shop${count === 1 ? '' : 's'}${capped}`;
}
