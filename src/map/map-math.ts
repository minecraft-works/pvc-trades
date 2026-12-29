/**
 * Map Coordinate Utilities
 *
 * Pure map maths, one API for both maps (shop map and navigation map):
 * - projection (Minecraft blocks ↔ Leaflet CRS.Simple, relative to a centre
 *   tile): {@link toLeafletCoords}, {@link toLeafletCoordsRelative},
 *   {@link fromLeafletCoordsRelative}
 * - zoom and scale: {@link calculateFitZoom}, {@link getMarkerScale}, {@link getFlightSeconds}
 * - distance: {@link clampToCircle}, {@link getEdgeMarkerSize}
 *
 * World names are in `worlds.ts`, which the page needs without a map.
 * Block ↔ tile transforms live in `tile-coords.ts`; this module builds on them.
 * The server's tile pyramid on a map (level per zoom, tile bounds and ranges)
 * is in `tile-pyramid.ts`.
 *
 * @module map/map-math
 */

import { getTileCoords } from '../tile-coords.js';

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

/** Default maximum zoom-out span in blocks per world (8:1 Overworld to Nether) */
const DEFAULT_WORLD_MAX_SPAN: Readonly<Record<string, number>> = {
    overworld: 100_000,
    the_nether: 12_500,
    the_end: 25_000,
};

/** Blocks the map's longer side spans zoomed out all the way when no world span is given */
const FAR_SPAN_BLOCKS = 38_400;
/** The zoom-out limit of a map at least that large (32 blocks a pixel) */
const LARGE_MAP_MIN_ZOOM = -5;

/**
 * Resolve the maximum zoom-out span (in blocks) for a world
 * @param worldId - Normalized world id (`overworld`, `the_nether`, `the_end`)
 * @param configured - Optional per-world overrides from `config.json`
 * @returns Maximum span in blocks
 */
export function getWorldMaxSpan(worldId: string | undefined, configured?: Readonly<Record<string, number | undefined>>): number {
    if (worldId === undefined) { return FAR_SPAN_BLOCKS; }
    return configured?.[worldId] ?? DEFAULT_WORLD_MAX_SPAN[worldId] ?? FAR_SPAN_BLOCKS;
}

/**
 * How far a map may zoom out:
 * - When `maxSpanBlocks` is given (world-dependent): fits `maxSpanBlocks` inside the
 *   shorter map edge so the whole configured world fits without clipping.
 * - Without `maxSpanBlocks`: fits `FAR_SPAN_BLOCKS` across the longer edge, capped at -5.
 *
 * @param width - Map width in pixels
 * @param height - Map height in pixels
 * @param maxSpanBlocks - Optional configured world span in blocks
 * @returns Leaflet's minZoom
 *
 * @example
 * getMinZoom(1200, 650) // -5
 * getMinZoom(370, 600)  // -6
 */
export function getMinZoom(width: number, height: number, maxSpanBlocks?: number): number {
    if (maxSpanBlocks !== undefined && maxSpanBlocks > 0) {
        const shortSide = Math.min(width, height);
        if (shortSide <= 0) { return LARGE_MAP_MIN_ZOOM; }
        return calculateFitZoom(shortSide, maxSpanBlocks);
    }
    const side = Math.max(width, height);
    if (side <= 0) { return LARGE_MAP_MIN_ZOOM; }
    return Math.min(LARGE_MAP_MIN_ZOOM, calculateFitZoom(side, FAR_SPAN_BLOCKS));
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
