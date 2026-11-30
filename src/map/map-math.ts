/**
 * Map Coordinate Utilities
 *
 * Pure map maths, one API for both maps (shop map and navigation map):
 * - worlds: {@link isNether}, {@link getWorldId}, {@link getWorldDisplayName}
 * - projection (Minecraft blocks ↔ Leaflet CRS.Simple, relative to a centre
 *   tile): {@link toLeafletCoords}, {@link toLeafletCoordsRelative},
 *   {@link fromLeafletCoordsRelative}, {@link getTileLatLngBounds},
 *   {@link getTileRangeInView}
 * - zoom and scale: {@link calculateFitZoom}, {@link getMarkerScale},
 *   {@link getActivePyramidLevel}, {@link getLevelsToLoad}, {@link getFlightSeconds}
 * - distance: {@link clampToCircle}, {@link getEdgeMarkerSize}
 *
 * Block ↔ tile transforms live in `tile-coords.ts`; this module builds on them.
 * `getTradeKey` is here for historical reasons (many modules import it).
 *
 * @module map/map-math
 */

import { getTileBounds, getTileCoords } from '../tile-coords.js';
import { DETAIL_LEVEL } from './tile-layout.js';

// ============================================================================
// World Detection
// ============================================================================

/**
 * Check if a world name represents the Nether dimension.
 *
 * @param world - World name (e.g., 'world_nether', 'minecraft:the_nether')
 * @returns true if world is the Nether
 *
 * @example
 * isNether('world_nether')        // true
 * isNether('minecraft:the_nether') // true
 * isNether('world')               // false
 */
export function isNether(world: string): boolean {
    return world.toLowerCase().includes('nether');
}

/** Item fields that distinguish otherwise identical trades */
interface TradeKeyItem {
    readonly amount: number;
    readonly name?: string | undefined;
    readonly lore?: readonly string[] | undefined;
    readonly enchant?: Readonly<Record<string, number>> | undefined;
}

/**
 * Short, stable FNV-1a hash (base 36) for compact keys
 * @param text - Text to hash
 * @returns Base-36 hash
 */
function hashString(text: string): string {
    let hash = 0x81_1C_9D_C5;
    for (const char of text) {
        hash ^= char.codePointAt(0) ?? 0;
        hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
    }
    return hash.toString(36);
}

function itemExtras(item: TradeKeyItem | undefined): string {
    if (!item) { return ''; }
    const enchant = Object.entries(item.enchant ?? {}).map(([key, level]) => `${key}=${level}`).toSorted((a, b) => a.localeCompare(b));
    const extras = [...(item.lore ?? []), ...enchant];
    if (extras.length === 0) { return ''; }
    // A filled shulker box shows its contents, so its name ("mending") is only kept here
    if (item.name) { extras.push(`name=${item.name}`); }
    return extras.join('\n');
}

/**
 * Generate a unique key for a trade based on location, items and amounts.
 * Used for cart persistence, navigation progress, snapshots and row identity.
 *
 * The readable prefix is `x,y,z,world,result,cost`. Amounts and a hash of
 * lore/enchantments are appended when known, so two trades at the same shop
 * that differ only in amount or in shulker contents get different keys.
 *
 * @param trade - Trade with location and item info
 * @param trade.x - X coordinate in Minecraft blocks
 * @param trade.y - Y coordinate (height) in Minecraft blocks
 * @param trade.z - Z coordinate in Minecraft blocks
 * @param trade.world - World name (e.g., 'overworld', 'the_nether')
 * @param trade.costName - Display name of the cost item
 * @param trade.resultName - Display name of the result item
 * @param trade.resultAmount - Amount received (optional)
 * @param trade.resultItem - Received item stack (optional)
 * @param trade.item1 - First cost item stack (optional)
 * @param trade.item2 - Second cost item stack (optional)
 * @returns Unique string key
 *
 * @example
 * getTradeKey(trade) // '100,64,-200,overworld,Diamond,Shulker box|3:1#k2x9f1'
 */
export function getTradeKey(trade: {
    x: number; y: number; z: number; world: string; costName: string; resultName: string;
    resultAmount?: number; resultItem?: TradeKeyItem; item1?: TradeKeyItem; item2?: TradeKeyItem | undefined;
}): string {
    const base = `${trade.x},${trade.y},${trade.z},${trade.world},${trade.resultName},${trade.costName}`;
    if (trade.item1 === undefined || trade.resultAmount === undefined) { return base; }

    const amounts = [trade.resultAmount, trade.item1.amount, trade.item2?.amount]
        .filter(amount => amount !== undefined)
        .join(':');
    const extras = [trade.resultItem, trade.item1, trade.item2].map(item => itemExtras(item));
    const hash = extras.some(Boolean) ? `#${hashString(extras.join('\u0000'))}` : '';
    return `${base}|${amounts}${hash}`;
}

/**
 * Get world ID for tile URLs from world name.
 * Normalizes various Minecraft world name formats to tile path names.
 *
 * @param world - World name in any format
 * @returns Normalized world ID ('overworld', 'the_nether', or 'the_end')
 *
 * @example
 * getWorldId('world')              // 'overworld'
 * getWorldId('minecraft:the_nether') // 'the_nether'
 * getWorldId('world_the_end')      // 'the_end'
 */
export function getWorldId(world: string): string {
    const lower = world.toLowerCase();
    if (lower.includes('nether')) {
        return 'the_nether';
    }
    if (lower.includes('end')) {
        return 'the_end';
    }
    return 'overworld';
}

/**
 * Get a human-readable display name for a world.
 *
 * @param world - The raw world identifier
 * @returns Display name for the world
 *
 * @example
 * getWorldDisplayName('the_nether') // 'Nether'
 */
export function getWorldDisplayName(world: string): string {
    if (world.includes('nether')) {
        return 'Nether';
    }
    if (world.includes('end')) {
        return 'The End';
    }
    return 'Overworld';
}

// ============================================================================
// Tile & Coordinate Conversions
// ============================================================================

/**
 * Calculate offset within a tile (0 to tileSize-1).
 *
 * @param x - Minecraft X coordinate
 * @param z - Minecraft Z coordinate
 * @param tileSize - Size of tiles in blocks (default 512)
 * @returns Offset within tile { offsetX, offsetZ }
 *
 * @example
 * getTileOffset(600, -100, 512) // { offsetX: 88, offsetZ: 412 }
 */
export function getTileOffset(x: number, z: number, tileSize = 512): { offsetX: number; offsetZ: number } {
    const { tileX, tileZ } = getTileCoords(x, z, tileSize);
    return {
        offsetX: x - tileX * tileSize,
        offsetZ: z - tileZ * tileSize
    };
}

/**
 * Calculate Leaflet zoom level needed to fit content in a container.
 * Uses CRS.Simple formula: pixels = units × 2^zoom
 *
 * @param containerSize - Container size in pixels
 * @param contentSize - Content size in coordinate units
 * @returns Zoom level (can be fractional)
 *
 * @example
 * calculateFitZoom(800, 512) // ~0.64 (content slightly smaller than container)
 */
export function calculateFitZoom(containerSize: number, contentSize: number): number {
    return Math.log2(containerSize / contentSize);
}

/** Smallest and largest marker scale on the shop map */
const MARKER_SCALE_MIN = 0.7;
const MARKER_SCALE_MAX = 1.6;
/** How strongly markers follow the zoom: 0.25 → 19% bigger per zoom level */
const MARKER_SCALE_PER_ZOOM = 0.25;

/**
 * Size of map markers relative to zoom 0. Markers grow gently when zooming
 * in and shrink when zooming out (far less than the map itself), within
 * limits so they stay visible and don't cover the map.
 *
 * @param zoom - Leaflet zoom (may be fractional)
 * @returns Scale factor for marker size
 *
 * @example
 * getMarkerScale(0)  // 1
 * getMarkerScale(2)  // ≈ 1.41
 * getMarkerScale(-8) // 0.7 (minimum)
 */
export function getMarkerScale(zoom: number): number {
    return Math.min(MARKER_SCALE_MAX, Math.max(MARKER_SCALE_MIN, 2 ** (zoom * MARKER_SCALE_PER_ZOOM)));
}

/**
 * Leaflet zoom at which the detail (highest-resolution) tile level shows: one
 * tile pixel per screen pixel (server tiles are 1 px per block at detail).
 * With a factor-2 pyramid, each coarser level shows from 1 zoom unit lower.
 */
const ZOOM_SHOW_DETAIL = 0;

/**
 * Coarsest pyramid level, always shown beneath the current level: a handful
 * of tiles covers the whole view, so anything not loaded yet shows blurry
 * terrain instead of an empty map
 */
export const UNDERLAY_LEVEL = 0;

/**
 * Pyramid level to show at a Leaflet zoom.
 *
 * @param zoom - Leaflet zoom (may be fractional)
 * @returns Pyramid level (0 = coarsest, {@link DETAIL_LEVEL} = detail)
 *
 * @example
 * getActivePyramidLevel(0)    // 4 (detail)
 * getActivePyramidLevel(-1.5) // 2
 */
export function getActivePyramidLevel(zoom: number): number {
    for (let level = DETAIL_LEVEL; level > 0; level--) {
        if (zoom >= ZOOM_SHOW_DETAIL - (DETAIL_LEVEL - level)) { return level; }
    }
    return 0;
}

/**
 * Levels to request for a zoom: the level shown there, plus the coarse
 * underlay that stays visible beneath it.
 *
 * @param zoom - Leaflet zoom
 * @returns Pyramid levels, shown level first
 */
export function getLevelsToLoad(zoom: number): number[] {
    const level = getActivePyramidLevel(zoom);
    return level === UNDERLAY_LEVEL ? [level] : [level, UNDERLAY_LEVEL];
}

/** Flight to a player: seconds for a short hop, extra per doubling of the distance (in screens), and at most */
const FLIGHT_MIN_SECONDS = 0.5;
const FLIGHT_SECONDS_PER_DOUBLING = 0.25;
const FLIGHT_MAX_SECONDS = 1.6;

/**
 * Flight time across a map: short hops are quick, long trips take a little longer.
 *
 * @param distancePx - Distance from the view centre to the destination, in pixels
 * @param viewWidthPx - Width of the view, in pixels
 * @returns Duration in seconds
 *
 * @example
 * getFlightSeconds(0, 800)    // 0.5
 * getFlightSeconds(800, 800)  // 0.75 (one screen away)
 */
export function getFlightSeconds(distancePx: number, viewWidthPx: number): number {
    const screens = distancePx / Math.max(viewWidthPx, 1);
    return Math.min(FLIGHT_MAX_SECONDS, FLIGHT_MIN_SECONDS + Math.log2(1 + screens) * FLIGHT_SECONDS_PER_DOUBLING);
}

/**
 * Convert Minecraft coordinates to Leaflet CRS.Simple latLng.
 * In CRS.Simple, lat = -z (inverted), lng = x.
 *
 * @param x - Minecraft X coordinate
 * @param z - Minecraft Z coordinate
 * @param tileSize - Tile size for offset calculation
 * @returns Leaflet-compatible { lat, lng }
 *
 * @example
 * toLeafletCoords(100, 200) // { lat: -200 % 512, lng: 100 % 512 }
 */
export function toLeafletCoords(
    x: number,
    z: number,
    tileSize = 512
): { lat: number; lng: number } {
    const { offsetX, offsetZ } = getTileOffset(x, z, tileSize);
    return {
        lat: -offsetZ,  // Invert Z for screen coords (negative = down)
        lng: offsetX
    };
}

/**
 * Convert Minecraft world coordinates to Leaflet coords relative to a center tile.
 * Used for placing markers (like players) relative to a shop's tile.
 * @param x - Minecraft X coordinate in blocks
 * @param z - Minecraft Z coordinate in blocks
 * @param centerTileX - X tile coordinate of the center tile
 * @param centerTileZ - Z tile coordinate of the center tile
 * @param tileSize - Size of tiles in blocks (default 512)
 * @returns Leaflet-compatible { lat, lng } relative to the center tile
 */
export function toLeafletCoordsRelative(
    x: number,
    z: number,
    centerTileX: number,
    centerTileZ: number,
    tileSize = 512
): { lat: number; lng: number } {
    // Calculate the block offset from the center tile's origin
    const centerOriginX = centerTileX * tileSize;
    const centerOriginZ = centerTileZ * tileSize;

    const relativeX = x - centerOriginX;
    const relativeZ = z - centerOriginZ;

    return {
        lat: -relativeZ,  // Invert Z for screen coords
        lng: relativeX
    };
}

/**
 * Convert Leaflet coords back to Minecraft world coordinates relative to a center tile.
 * Inverse of toLeafletCoordsRelative.
 * @param lat - Leaflet latitude (negative Z)
 * @param lng - Leaflet longitude (X)
 * @param centerTileX - X tile coordinate of the center tile
 * @param centerTileZ - Z tile coordinate of the center tile
 * @param tileSize - Size of tiles in blocks (default 512)
 * @returns Minecraft block coordinates { x, z }
 */
export function fromLeafletCoordsRelative(
    lat: number,
    lng: number,
    centerTileX: number,
    centerTileZ: number,
    tileSize = 512
): { x: number; z: number } {
    const centerOriginX = centerTileX * tileSize;
    const centerOriginZ = centerTileZ * tileSize;

    return {
        x: Math.round(lng + centerOriginX),
        z: Math.round(-lat + centerOriginZ)  // Invert back from screen coords
    };
}

/**
 * Clamp a point to the edge of a circle if it's outside.
 * Returns the original point if inside, or the nearest point on the circle edge if outside.
 *
 * @param lat - Latitude (y coordinate)
 * @param lng - Longitude (x coordinate)
 * @param centerLat - Circle center latitude
 * @param centerLng - Circle center longitude
 * @param radius - Circle radius in coordinate units
 * @returns The clamped coordinates and whether the point was outside
 */
export function clampToCircle(
    lat: number,
    lng: number,
    centerLat: number,
    centerLng: number,
    radius: number
): { lat: number; lng: number; clamped: boolean } {
    const dx = lng - centerLng;
    const dy = lat - centerLat;
    const distance = Math.hypot(dx, dy);

    if (distance <= radius) {
        return { lat, lng, clamped: false };
    }

    // Normalize and scale to circle edge
    const scale = radius / distance;
    return {
        lat: centerLat + dy * scale,
        lng: centerLng + dx * scale,
        clamped: true
    };
}

/**
 * Size of a rim marker for a player off the round map: nearby players get a
 * big dot, far away ones a small one.
 *
 * @param distance - Distance from the map centre, in map units
 * @param visibleRadius - Radius of the round map, in map units
 * @returns Dot size in pixels (4 to 12)
 *
 * @example
 * getEdgeMarkerSize(100, 100)   // 11
 * getEdgeMarkerSize(1e6, 100)   // 4
 */
export function getEdgeMarkerSize(distance: number, visibleRadius: number): number {
    const minSize = 4;
    const maxSize = 12;
    const logScale = Math.log10(distance / visibleRadius + 1);
    return Math.round(Math.max(minSize, maxSize - logScale * 4));
}

// ============================================================================
// Tiles on a map
// ============================================================================

/** A tile of the server's pyramid: its coordinates and the blocks it covers */
export interface PyramidTile {
    readonly tileX: number;
    readonly tileZ: number;
    readonly blocksPerTile: number;
}

/** Detail tile a map's Leaflet coordinates are relative to */
export interface CenterTile {
    readonly tileX: number;
    readonly tileZ: number;
}

/** Leaflet bounds `[[south, west], [north, east]]` */
export type LatLngBoundsTuple = [[number, number], [number, number]];

/** Leaflet view bounds (CRS.Simple: lng = x, lat = −z) */
export interface ViewBounds {
    readonly west: number;
    readonly east: number;
    readonly north: number;
    readonly south: number;
}

/** Tile coordinates covering an area, inclusive */
export interface TileSpan {
    readonly minTileX: number;
    readonly maxTileX: number;
    readonly minTileZ: number;
    readonly maxTileZ: number;
}

/**
 * Leaflet bounds of a tile on a map whose coordinates are relative to a centre tile.
 *
 * @param tile - Tile and the blocks it covers
 * @param center - Centre tile of the map
 * @param tileSize - Blocks per detail tile (default 512)
 * @returns Bounds `[[south, west], [north, east]]`
 *
 * @example
 * getTileLatLngBounds({ tileX: 1, tileZ: 0, blocksPerTile: 512 }, { tileX: 0, tileZ: 0 })
 * // [[-512, 512], [0, 1024]]
 */
export function getTileLatLngBounds(tile: PyramidTile, center: CenterTile, tileSize = 512): LatLngBoundsTuple {
    const { west, east, north, south } = getTileBounds(tile.tileX, tile.tileZ, tile.blocksPerTile);
    const southWest = toLeafletCoordsRelative(west, south, center.tileX, center.tileZ, tileSize);
    const northEast = toLeafletCoordsRelative(east, north, center.tileX, center.tileZ, tileSize);
    return [[southWest.lat, southWest.lng], [northEast.lat, northEast.lng]];
}

/**
 * Tiles of one pyramid level that cover a map view.
 *
 * @param view - Leaflet bounds of the view
 * @param blocksPerTile - Blocks per tile at the level
 * @param center - Centre tile of the map
 * @param tileSize - Blocks per detail tile (default 512)
 * @returns Tile span at that level
 *
 * @example
 * getTileRangeInView({ west: 0, east: 600, north: 0, south: -100 }, 512, { tileX: 0, tileZ: 0 })
 * // { minTileX: 0, maxTileX: 1, minTileZ: 0, maxTileZ: 0 }
 */
export function getTileRangeInView(view: ViewBounds, blocksPerTile: number, center: CenterTile, tileSize = 512): TileSpan {
    const centerX = center.tileX * tileSize;
    const centerZ = center.tileZ * tileSize;
    return {
        minTileX: Math.floor((centerX + view.west) / blocksPerTile),
        maxTileX: Math.floor((centerX + view.east) / blocksPerTile),
        minTileZ: Math.floor((centerZ - view.north) / blocksPerTile),
        maxTileZ: Math.floor((centerZ - view.south) / blocksPerTile),
    };
}
