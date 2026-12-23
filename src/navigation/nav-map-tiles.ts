/**
 * Tiles of the navigation map: the overview level always, the detail level
 * when zoomed in, for the tiles in view (plus one tile around it).
 *
 * @module navigation/nav-map-tiles
 */

import type * as L from 'leaflet';

import { debugTiles } from '../debug.js';
import { calculateOverviewCoords, loadTileToMap, TILE_CONFIG } from '../map/tile-loader.js';
import { type CenterTile, getTileLatLngBounds } from '../map/tile-pyramid.js';
import type { TileRange } from '../map/tile-types.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { RouteStop } from '../routing/route-stop.js';
import { getTileCoords } from '../tile-coords.js';

/** Blocks around the route's stops the first view covers */
const ROUTE_MARGIN_BLOCKS = 256;
/** Below this zoom only overview tiles load */
const DETAIL_MIN_ZOOM = -2;

/** What a batch of tile requests needs */
interface TileLoadContext {
    readonly map: L.Map;
    readonly worldId: string;
    readonly range: TileRange;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
    /** Tiles already on this map */
    readonly addedToMap: Set<string>;
}

/**
 * Load the overview tiles that contain the detail tiles of a range (plus one around it)
 * @param context - Map, world, range and centre
 * @returns Number of overview tiles requested
 */
function loadOverviewTiles(context: TileLoadContext): number {
    const { map, worldId, range, center, addedToMap } = context;
    const overviewTiles = new Set<string>();
    for (let tz = range.minTileZ - 1; tz <= range.maxTileZ + 1; tz++) {
        for (let tx = range.minTileX - 1; tx <= range.maxTileX + 1; tx++) {
            const overview = calculateOverviewCoords(tx, tz);
            const key = `${overview.x},${overview.z}`;
            if (overviewTiles.has(key)) { continue; }
            overviewTiles.add(key);
            const tile = { tileX: overview.x, tileZ: overview.z, blocksPerTile: TILE_CONFIG.overviewTileBlocks };
            const bounds = getTileLatLngBounds(tile, center, TILE_CONFIG.tileSize);
            loadTileToMap({ map, worldId, bounds, addedToMap, zoom: TILE_CONFIG.fallbackZoom, tx: overview.x, tz: overview.z, pane: 'tilesOverview' });
        }
    }
    return overviewTiles.size;
}

/**
 * Load the detail tiles of a range (plus one around it)
 * @param context - Map, world, range and centre
 * @returns Number of detail tiles requested
 */
function loadDetailTiles(context: TileLoadContext): number {
    const { map, worldId, range, center, addedToMap } = context;
    let requested = 0;
    for (let tz = range.minTileZ - 1; tz <= range.maxTileZ + 1; tz++) {
        for (let tx = range.minTileX - 1; tx <= range.maxTileX + 1; tx++) {
            requested++;
            const bounds = getTileLatLngBounds({ tileX: tx, tileZ: tz, blocksPerTile: TILE_CONFIG.tileSize }, center, TILE_CONFIG.tileSize);
            loadTileToMap({ map, worldId, tx, tz, bounds, addedToMap, zoom: TILE_CONFIG.maxZoom, pane: 'tilesDetail' });
        }
    }
    return requested;
}

/**
 * Detail tiles around a route's stops, as seen in a world (nether × 8 = overworld)
 * @param stops - Route stops
 * @param viewWorld - World the map shows
 * @returns Tile range and its centre tile
 */
export function getRouteTileRange(stops: readonly RouteStop[], viewWorld: string): TileRange {
    const viewCoords = stops.map(stop => toViewCoords(stop.x, stop.z, stop.world, viewWorld));
    const xs = viewCoords.map(coords => coords.x);
    const zs = viewCoords.map(coords => coords.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);

    const { tileX: minTileX, tileZ: minTileZ } = getTileCoords(minX - ROUTE_MARGIN_BLOCKS, minZ - ROUTE_MARGIN_BLOCKS, TILE_CONFIG.tileSize);
    const { tileX: maxTileX, tileZ: maxTileZ } = getTileCoords(maxX + ROUTE_MARGIN_BLOCKS, maxZ + ROUTE_MARGIN_BLOCKS, TILE_CONFIG.tileSize);
    const { tileX: centerTileX, tileZ: centerTileZ } = getTileCoords((minX + maxX) / 2, (minZ + maxZ) / 2, TILE_CONFIG.tileSize);

    return { minTileX, maxTileX, minTileZ, maxTileZ, centerTileX, centerTileZ };
}

/**
 * Detail tiles in a map's view
 * @param map - Navigation map
 * @param center - Tile the map's coordinates are relative to
 * @returns Tile range in view
 */
function getViewTileRange(map: L.Map, center: CenterTile): TileRange {
    const bounds = map.getBounds();
    const minTileX = center.tileX + Math.floor(bounds.getWest() / TILE_CONFIG.tileSize);
    const maxTileX = center.tileX + Math.ceil(bounds.getEast() / TILE_CONFIG.tileSize);
    const minTileZ = center.tileZ - Math.ceil(bounds.getNorth() / TILE_CONFIG.tileSize);
    const maxTileZ = center.tileZ - Math.floor(bounds.getSouth() / TILE_CONFIG.tileSize);
    return {
        minTileX, maxTileX, minTileZ, maxTileZ,
        centerTileX: Math.floor((minTileX + maxTileX) / 2),
        centerTileZ: Math.floor((minTileZ + maxTileZ) / 2),
    };
}

/**
 * Load the tiles of a range: overview always, detail when zoomed in far enough
 * @param map - Navigation map
 * @param options - World, range, map centre and the tiles already on the map
 */
function loadNavMapTiles(map: L.Map, options: Omit<TileLoadContext, 'map'>): void {
    const { worldId, range, center } = options;
    const zoom = map.getZoom();
    debugTiles('loadNavMapTiles: world=%s tileRange=[%d,%d]->[%d,%d] posCenter=[%d,%d] zoom=%d',
        worldId, range.minTileX, range.minTileZ, range.maxTileX, range.maxTileZ, center.tileX, center.tileZ, zoom);

    const context: TileLoadContext = { map, ...options };
    const overview = loadOverviewTiles(context);
    let detail = 0;
    if (zoom > DETAIL_MIN_ZOOM) {
        detail = loadDetailTiles(context);
    } else {
        debugTiles('loadNavMapTiles: skipping detail tiles (currentZoom=%d <= -2)', zoom);
    }
    debugTiles('loadNavMapTiles: requested overview=%d detail=%d', overview, detail);
}

/**
 * Load the tiles in view now and after every pan and zoom, while the map shows
 * @param map - Navigation map, with its view
 * @param options - World, centre tile and whether the map shows
 * @param options.worldId - World whose tiles the map shows
 * @param options.center - Tile the map's coordinates are relative to
 * @param options.isShown - Whether the map shows: a hidden map (a resize while it is hidden) requests nothing
 */
export function loadNavMapTilesInView(
    map: L.Map,
    options: { readonly worldId: string; readonly center: CenterTile; readonly isShown: () => boolean },
): void {
    const { center, worldId, isShown } = options;
    const addedToMap = new Set<string>();
    const loadInView = (): void => {
        if (!isShown()) { return; }
        const range = getViewTileRange(map, center);
        debugTiles('loadVisibleNavMapTiles: view range [%d,%d]->[%d,%d]', range.minTileX, range.minTileZ, range.maxTileX, range.maxTileZ);
        loadNavMapTiles(map, { center, range, addedToMap, worldId });
    };
    loadInView();
    map.on('moveend zoomend', loadInView);
}
