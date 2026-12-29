/**
 * The results map's view (ADR-043): which world it opens on, where its
 * centre tile is, the Nearby circle and its origin, and fitting the shops
 * into the round map, or zooming in on one shop (a clicked row's).
 *
 * @module map/results-map
 */

import type * as L from 'leaflet';

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import { WORLDS } from '../constants/game.js';
import { RESULTS_MAP } from '../constants/thresholds.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { DeviationResult } from '../search/deviation.js';
import type { DistanceOrigin } from '../search/nearby.js';
import { getTileCoords } from '../tile-coords.js';
import type { Trade } from '../types.js';
import { leaflet } from './leaflet.js';
import { calculateFitZoom, toLeafletCoordsRelative } from './map-math.js';
import type { MapLook } from './map-view-entry.js';
import type { ResultShop } from './result-shops.js';
import { Z_BELOW_SHOP_DOTS } from './shop-map-markers.js';
import { TILE_CONFIG } from './tile-loader.js';
import type { CenterTile } from './tile-pyramid.js';
import { getWorldDisplayName, getWorldId, isNether } from './worlds.js';

/** Room kept free around the fitted shops: for the label, legend and the players on the map's edge */
const FIT_PADDING_PX = 56;
/** Extra room on the right edge so fitted markers stay clear of the stacked top-right map controls */
const FIT_PADDING_RIGHT_PX = 112;
/** Tiles that fit across the map when it opens on one shop */
const FOCUS_VISIBLE_TILES = 3;

/** What the results map shows: the shops of the current results */
export interface ResultsMapView {
    /** The search, as its recent-search pill reads ("elytra · by Valiant"); empty without one */
    readonly search: string;
    /** Every shop in the results, in their order */
    readonly shops: readonly ResultShop[];
    readonly getDeviation: (trade: Trade) => DeviationResult | undefined;
    /** Nearby's origin and radius while the filter is on */
    readonly nearby: { readonly origin: DistanceOrigin; readonly radius: number } | undefined;
    /** The shop the map opens on (a clicked row's), when the results have it */
    readonly focused?: ResultShop | undefined;
    /** The dots are places that are no shops (where an item was seen): counted as places */
    readonly places?: true;
    /** No deals are judged (a shop alone, places): the dots' legend has nothing to say */
    readonly unjudged?: true;
    /** The gallery layers' items (the Map view): drawn as themselves, counted by their nouns */
    readonly placed?: readonly ResultShop[];
    /** The Map view with its Shops layer off: no shop dots, none counted */
    readonly shopsOff?: true;
    /** The Map view with its Players layer off */
    readonly playersOff?: true;
    /** The Map view in Double (side-by-side) mode: world toggle is hidden */
    readonly doubleView?: true;
    /** Enabled personal bookmarks shown when the Bookmarks layer is on */
    readonly bookmarks?: readonly BookmarkItem[];
    /** Focused bookmark id to highlight with a clear selection ring */
    readonly selectedBookmarkId?: string | undefined;
}

/**
 * Everything the map marks: the shops, then what was placed
 * @param view - Results map view
 * @returns The spots
 */
export function spotsOf(view: ResultsMapView): readonly ResultShop[] {
    return view.placed && view.placed.length > 0 ? [...view.shops, ...view.placed] : view.shops;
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
    for (const shop of spotsOf(view)) {
        if (getWorldId(shop.world) === worldId) { xs.push(shop.x); zs.push(shop.z); }
    }
    const circle = circleIn(view, worldId);
    if (circle) { xs.push(circle.x - circle.radius, circle.x + circle.radius); zs.push(circle.z - circle.radius, circle.z + circle.radius); }
    const { tileX, tileZ } = getTileCoords(middleOf(xs), middleOf(zs), TILE_CONFIG.tileSize);
    return { tileX, tileZ };
}

/**
 * Min and max of a list of coordinates, in one pass (no spread into Math.min/max)
 * @param values - Coordinates
 * @returns Smallest and largest, or undefined for none
 */
function rangeOf(values: readonly number[]): { readonly min: number; readonly max: number } | undefined {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const value of values) {
        if (value < min) { min = value; }
        if (value > max) { max = value; }
    }
    return values.length === 0 ? undefined : { min, max };
}

/**
 * The middle of a range of coordinates
 * @param values - Coordinates
 * @returns Halfway between the smallest and largest; 0 for none
 */
function middleOf(values: readonly number[]): number {
    const range = rangeOf(values);
    return range ? (range.min + range.max) / 2 : 0;
}

/**
 * Draw the Nearby circle and its origin (once the map has a view)
 * @param map - Results map
 * @param view - Results map view
 * @param worldId - Viewed world
 * @param center - Centre tile
 * @returns Them, as one layer to take off again; undefined without Nearby
 */
export function addNearbyCircle(map: L.Map, view: ResultsMapView, worldId: string, center: CenterTile): L.Layer | undefined {
    const circle = circleIn(view, worldId);
    if (!circle || !view.nearby) { return undefined; }
    const position = toLeafletCoordsRelative(circle.x, circle.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    const isMe = view.nearby.origin.kind !== 'spawn';
    return leaflet().layerGroup([leaflet().circle(position, { radius: circle.radius, className: 'results-map-radius', interactive: false }), leaflet().marker(position, {
        icon: leaflet().divIcon({ className: `results-map-origin${isMe ? ' results-map-origin--me' : ''}`, iconSize: [14, 14], iconAnchor: [7, 7] }),
        interactive: false,
        keyboard: false,
        // Spawn has the admin shops: their dots stay on top
        zIndexOffset: Z_BELOW_SHOP_DOTS,
    })]).addTo(map);
}

/** A place in a world's block coordinates */
interface Spot {
    readonly x: number;
    readonly z: number;
}

/** Spawn, the middle of every world */
const SPAWN: Spot = { x: 0, z: 0 };

/** Relative offsets of a cell and its 8 surrounding cells */
const GRID_NEIGHBORS: readonly (readonly [number, number])[] = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]];

/**
 * Count how many weighted spots lie within `radius` of `from` using a spatial grid
 * @param grid - Spots bucketed by cell of size `radius`
 * @param from - Centre spot
 * @param radius - Search radius in blocks
 * @returns Total weight within `radius`
 */
function countAround(grid: ReadonlyMap<string, readonly { readonly spot: Spot; readonly weight: number }[]>, from: Spot, radius: number): number {
    const limit = radius * radius;
    const cellX = Math.floor(from.x / radius);
    const cellZ = Math.floor(from.z / radius);
    let total = 0;
    for (const [dx, dz] of GRID_NEIGHBORS) {
        for (const entry of grid.get(`${String(cellX + dx)},${String(cellZ + dz)}`) ?? []) {
            const deltaX = entry.spot.x - from.x;
            const deltaZ = entry.spot.z - from.z;
            if (deltaX * deltaX + deltaZ * deltaZ <= limit) { total += entry.weight; }
        }
    }
    return total;
}

/**
 * Whether all spots fit within a `span` × `span` square
 * @param spots - Spots in one world
 * @param span - Side length in blocks
 * @returns True when empty or within `span` in both X and Z
 */
function fitsInSpan(spots: readonly Spot[], span: number): boolean {
    const xs = rangeOf(spots.map(spot => spot.x));
    const zs = rangeOf(spots.map(spot => spot.z));
    return !xs || !zs || (xs.max - xs.min <= span && zs.max - zs.min <= span);
}

/**
 * Deduplicate spots by coordinate and bucket them into a spatial grid of cell size `radius`
 * @param spots - Spots in one world
 * @param radius - Cell size in blocks
 * @returns Deduplicated weighted spots and their grid
 */
function buildSpotGrid(spots: readonly Spot[], radius: number): {
    readonly unique: readonly { readonly spot: Spot; weight: number }[];
    readonly grid: ReadonlyMap<string, readonly { readonly spot: Spot; readonly weight: number }[]>;
} {
    const unique: { readonly spot: Spot; weight: number }[] = [];
    const byCoord = new Map<string, { readonly spot: Spot; weight: number }>();
    for (const spot of spots) {
        const key = `${String(spot.x)},${String(spot.z)}`;
        const existing = byCoord.get(key);
        if (existing) { existing.weight++; } else {
            const entry = { spot, weight: 1 };
            byCoord.set(key, entry);
            unique.push(entry);
        }
    }
    const grid = new Map<string, { readonly spot: Spot; readonly weight: number }[]>();
    for (const entry of unique) {
        const key = `${String(Math.floor(entry.spot.x / radius))},${String(Math.floor(entry.spot.z / radius))}`;
        const bucket = grid.get(key);
        if (bucket) { bucket.push(entry); } else { grid.set(key, [entry]); }
    }
    return { unique, grid };
}

/**
 * Where the map opens when the shops don't fit across it at its widest zoom
 * (far-off bases are 30,000 blocks out): on the preferred place (spawn, or
 * Nearby's origin) while it has at least half as many shops within one map's
 * width as the busiest place, else on that busiest shop. The shops left out
 * show on the map's rim.
 * @param spots - The shops (and the Nearby circle's corners) of one world
 * @param span - Blocks across the map at its widest zoom
 * @param preferred - Where it opens when that shows enough shops
 * @returns Where to centre the map, or undefined when everything fits
 */
export function openingCenter(spots: readonly Spot[], span: number, preferred: Spot = SPAWN): Spot | undefined {
    if (fitsInSpan(spots, span)) { return undefined; }
    const radius = span / 2;
    if (radius <= 0) { return preferred; }
    const { unique, grid } = buildSpotGrid(spots, radius);
    const preferredCount = countAround(grid, preferred, radius);
    if (preferredCount * 2 >= spots.length) { return preferred; }
    let busiest: Spot | undefined;
    let busiestCount = 0;
    for (const { spot } of unique) {
        const count = countAround(grid, spot, radius);
        if (count > busiestCount) {
            busiestCount = count;
            busiest = spot;
        }
    }
    return !busiest || preferredCount * 2 >= busiestCount ? preferred : busiest;
}

/**
 * Look at the world's shops and the Nearby circle: fit them into the round map,
 * or open on spawn when they don't fit (`openingCenter`); places (where an
 * item was seen) that don't fit open on the newest of them, close up
 * @param map - Results map, sized
 * @param view - Results map view
 * @param worldId - Viewed world
 * @param center - Centre tile
 */
export function fitResults(map: L.Map, view: ResultsMapView, worldId: string, center: CenterTile): void {
    const toLatLng = (spot: Spot): L.LatLngLiteral => toLeafletCoordsRelative(spot.x, spot.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    const size = map.getSize();
    // Blocks across the map's shorter side at the widest automatic fit zoom (manual zoom can still go out to minZoom)
    const autoFitMinZoom = Math.max(map.getMinZoom(), RESULTS_MAP.AUTO_FIT_MIN_ZOOM);
    const widest = (Math.min(size.x, size.y) - 2 * FIT_PADDING_PX) / map.getZoomScale(autoFitMinZoom, 0);
    const spots: Spot[] = spotsOf(view).filter(shop => getWorldId(shop.world) === worldId);
    const circle = circleIn(view, worldId);
    if (circle) { spots.push({ x: circle.x - circle.radius, z: circle.z - circle.radius }, { x: circle.x + circle.radius, z: circle.z + circle.radius }); }
    const opening = openingCenter(spots, widest, circle ?? SPAWN);
    const bounds = leaflet().latLngBounds(spots.map(spot => toLatLng(spot)));
    const newest = view.placed?.find(spot => getWorldId(spot.world) === worldId) ?? spots[0];
    if (opening && view.places === true && newest) {
        // Places too far apart to show at once (a wall at spawn, another at the world border): the newest close up, the others a scroll away
        map.setView(toLatLng(newest), focusZoom(map), { animate: false });
    } else if (opening) {
        map.setView(toLatLng(opening), autoFitMinZoom, { animate: false });
    } else if (bounds.isValid()) {
        map.fitBounds(bounds, {
            paddingTopLeft: [FIT_PADDING_PX, FIT_PADDING_PX],
            paddingBottomRight: [FIT_PADDING_RIGHT_PX, FIT_PADDING_PX],
            maxZoom: RESULTS_MAP.MAX_FIT_ZOOM,
            animate: false,
        });
    } else {
        map.setView([0, 0], 0);
    }
}

/**
 * Open on one shop: centred on it, zoomed in to show its neighbourhood
 * (about three tiles across)
 * @param map - Results map, sized
 * @param shop - The shop to centre on, in the viewed world
 * @param center - Centre tile
 */
export function focusResultShop(map: L.Map, shop: ResultShop, center: CenterTile): void {
    map.setView(toLeafletCoordsRelative(shop.x, shop.z, center.tileX, center.tileZ, TILE_CONFIG.tileSize), focusZoom(map));
}

/**
 * The zoom that shows a shop's neighbourhood: about three tiles across
 * @param map - The map, sized
 * @returns The zoom
 */
function focusZoom(map: L.Map): number {
    const size = map.getSize();
    return calculateFitZoom(Math.min(size.x, size.y), TILE_CONFIG.tileSize * FOCUS_VISIBLE_TILES);
}

/**
 * Where a map looks now
 * @param map - The map
 * @param worldId - The world it shows
 * @param center - Its centre tile
 * @returns Its middle in blocks and its zoom
 */
export function readMapLook(map: L.Map, worldId: string, center: CenterTile): MapLook {
    const middle = map.getCenter();
    return { worldId, x: middle.lng + center.tileX * TILE_CONFIG.tileSize, z: -middle.lat + center.tileZ * TILE_CONFIG.tileSize, zoom: map.getZoom() };
}

/**
 * Look where the map looked before (the Map view shown again); a shop to
 * select that is out of sight comes into the middle, zoomed in at least
 * as far as on its own
 * @param map - Results map, sized
 * @param look - Where it looked, in the world shown
 * @param center - Centre tile
 * @param selected - The shop selected, if any
 */
export function restoreMapLook(map: L.Map, look: MapLook, center: CenterTile, selected?: ResultShop): void {
    const toLatLng = (x: number, z: number): L.LatLngLiteral => toLeafletCoordsRelative(x, z, center.tileX, center.tileZ, TILE_CONFIG.tileSize);
    map.setView(toLatLng(look.x, look.z), look.zoom, { animate: false });
    if (selected && !map.getBounds().contains(toLatLng(selected.x, selected.z))) {
        map.setView(toLatLng(selected.x, selected.z), Math.max(look.zoom, focusZoom(map)), { animate: false });
    }
}

/**
 * How many of the gallery layers' items there are, by what they are
 * @param marks - The items
 * @returns E.g. ["3 collectables", "1 picture"], in the order they come
 */
function countMarks(marks: readonly ResultShop[]): readonly string[] {
    const counts = new Map<string, { noun: readonly [string, string]; count: number }>();
    for (const mark of marks) {
        const noun = mark.noun ?? ['placed', 'placed'];
        const entry = counts.get(noun[0]) ?? { noun, count: 0 };
        counts.set(noun[0], { noun, count: entry.count + 1 });
    }
    return [...counts.values()].map(({ noun, count }) => `${String(count)} ${count === 1 ? noun[0] : noun[1]}`);
}

/**
 * What the map shows, counted: its shops (unless the Shops layer is off), then the layers' items
 * @param shops - How the shops are counted, or undefined with the layer off
 * @param marks - The layers' items
 * @returns E.g. "12 shops, 3 collectables", or "nothing" when it shows none
 */
function countShown(shops: string | undefined, marks: readonly ResultShop[]): string {
    const parts = [...(shops === undefined ? [] : [shops]), ...countMarks(marks)];
    return parts.length === 0 ? 'nothing' : parts.join(', ');
}

/**
 * The label under the results map
 * @param view - Results map view
 * @param worldId - Viewed world
 * @returns E.g. "Overworld: 12 shops", or "Overworld: 12 shops, 3 collectables"
 */
export function describeResults(view: ResultsMapView, worldId: string): string {
    const count = view.shops.filter(shop => getWorldId(shop.world) === worldId).length;
    const noun = view.places === true ? 'place' : 'shop';
    const marks = (view.placed ?? []).filter(spot => getWorldId(spot.world) === worldId);
    const plural = count === 1 ? '' : 's';
    const shops = view.shopsOff === true ? undefined : `${String(count)} ${noun}${plural}`;
    return `${getWorldDisplayName(worldId)}: ${countShown(shops, marks)}`;
}

/**
 * The results map's title: what was searched and what it marks
 * @param view - Results map view
 * @returns E.g. "Elytra: 15 shops", "All results: 998 shops", or "Dragon egg: 0 shops, 2 collectables"
 */
export function describeResultsTitle(view: ResultsMapView): string {
    const search = view.search ? `${view.search.charAt(0).toUpperCase()}${view.search.slice(1)}` : 'All results';
    const count = view.shops.length;
    const counted = `${String(count)} shop${count === 1 ? '' : 's'}`;
    return `${search}: ${countShown(view.shopsOff === true ? undefined : counted, view.placed ?? [])}`;
}

/**
 * The deal of a trade on a map without results: none
 * @returns Nothing
 */
function noDeviation(): DeviationResult | undefined {
    return;
}

/**
 * A map of one shop alone, without results around it (a route stop, a flip)
 * @param shop - The shop
 * @returns A view with only that shop
 */
export function viewOfShop(shop: ResultShop): ResultsMapView {
    return { shops: [shop], search: '', nearby: undefined, getDeviation: noDeviation, unjudged: true, playersOff: true };
}

/**
 * A map of places that are no shops (everywhere an item was seen), without results around them
 * @param places - The places, as dots
 * @returns A view with only those places, counted as places
 */
export function viewOfPlaces(places: readonly ResultShop[]): ResultsMapView {
    return { shops: places, search: '', nearby: undefined, getDeviation: noDeviation, places: true, unjudged: true, playersOff: true };
}

/**
 * The title of a map of several places: what was seen there, when they all
 * show the same, and how many places
 * @param titles - Each place's title
 * @returns E.g. "Dragon Egg: 3 places", or "3 places"
 */
export function describePlacesTitle(titles: readonly (string | undefined)[]): string {
    const count = `${String(titles.length)} place${titles.length === 1 ? '' : 's'}`;
    const [first] = titles;
    if (first !== undefined && titles.every(title => title === first)) { return `${first}: ${count}`; }
    return count;
}

/**
 * The title of a map that shows one shop alone
 * @param shop - The shop
 * @returns E.g. "enchant by Builder", or the name or owner alone
 */
export function describeShopTitle(shop: Pick<ResultShop, 'shopName' | 'shopOwner'>): string {
    const { shopName, shopOwner } = shop;
    if (shopName && shopOwner) { return `${shopName} by ${shopOwner}`; }
    return shopName ?? shopOwner ?? 'Shop';
}
