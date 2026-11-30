/**
 * Tiles of the server's zoom pyramid on a Leaflet map: which pyramid level a
 * zoom shows, and where tiles go on a map whose coordinates are relative to a
 * centre tile (their bounds, and the tiles covering a view).
 *
 * @module map/tile-pyramid
 */

import { getTileBounds } from '../tile-coords.js';
import { toLeafletCoordsRelative } from './map-math.js';
import { DETAIL_LEVEL } from './tile-layout.js';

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
