/**
 * Tiles of the shop map: one pane per pyramid level, the level for the
 * current zoom on top, a coarse underlay beneath, and tiles fetched ahead of
 * zooms and flights.
 *
 * @module map/shop-map-tiles
 */

import type * as L from 'leaflet';

import { leaflet } from './leaflet.js';
import { createLevelSwitcher } from './level-switcher.js';
import { blocksPerTile, DETAIL_LEVEL } from './tile-layout.js';
import { addTileOverlay, getTileUrl, TILE_CONFIG } from './tile-loader.js';
import {
    type CenterTile,
    getActivePyramidLevel,
    getLevelsToLoad,
    getTileLatLngBounds,
    getTileRangeInView,
    type TileSpan,
    UNDERLAY_LEVEL,
    type ViewBounds,
} from './tile-pyramid.js';

/** Least time between underlay checks while the map moves */
const UNDERLAY_MOVE_CHECK_MS = 100;
/** z-index of the pane of level 0; each finer level is one higher, all below Leaflet's overlay pane (400) */
const TILE_PANE_BASE_Z_INDEX = 350;

/** Options for {@link createShopMapTiles} */
export interface ShopMapTilesOptions {
    readonly worldId: string;
    /** Tile the map's coordinates are relative to */
    readonly center: CenterTile;
}

/** Public API */
export interface ShopMapTiles {
    /** Request the tiles the view shows (also runs after every pan and zoom) */
    loadVisible: () => void;
    /** Fetch the tiles a view will show into the browser cache */
    prefetchView: (center: L.LatLngExpression, zoom: number) => void;
    /** Put the coarse underlay under an area */
    loadUnderlay: (bounds: L.LatLngBounds) => void;
    /** Stop the level switcher's timer */
    dispose: () => void;
}

/**
 * Leaflet view bounds as plain numbers
 * @param bounds - Leaflet bounds
 * @returns West, east, north and south edge
 */
function toViewBounds(bounds: L.LatLngBounds): ViewBounds {
    return { west: bounds.getWest(), east: bounds.getEast(), north: bounds.getNorth(), south: bounds.getSouth() };
}

/**
 * Call `visit` for every tile in a span
 * @param span - Tile span
 * @param visit - Called with each tile's coordinates
 */
function forEachTile(span: TileSpan, visit: (tileX: number, tileZ: number) => void): void {
    for (let tileZ = span.minTileZ; tileZ <= span.maxTileZ; tileZ++) {
        for (let tileX = span.minTileX; tileX <= span.maxTileX; tileX++) { visit(tileX, tileZ); }
    }
}

/**
 * Set up the tiles of a shop map and load them as the view changes.
 * @param map - Shop map
 * @param options - World and centre tile
 * @returns Tile controls
 */
export function createShopMapTiles(map: L.Map, options: ShopMapTilesOptions): ShopMapTiles {
    const { worldId, center } = options;
    // One pane per pyramid level; the level switcher shows the current level
    // on top and keeps the previous one underneath while the new one loads.
    for (let level = 0; level <= DETAIL_LEVEL; level++) {
        map.createPane(`tilesLevel${level}`).style.zIndex = String(TILE_PANE_BASE_Z_INDEX + level);
    }
    const levels = createLevelSwitcher(level => map.getPane(`tilesLevel${level}`), DETAIL_LEVEL + 1, { underlayLevel: UNDERLAY_LEVEL });
    /** Tiles on the map per level, so the same tile is never added twice */
    const addedToMap = new Map<number, Set<string>>();
    /** Tile URLs already fetched ahead of a zoom, so they are not fetched twice */
    const prefetched = new Set<string>();

    const tileSpan = (level: number, bounds: L.LatLngBounds): TileSpan =>
        getTileRangeInView(toViewBounds(bounds), blocksPerTile(level), center, TILE_CONFIG.tileSize);

    function loadTile(level: number, tileX: number, tileZ: number): void {
        let seen = addedToMap.get(level);
        if (!seen) { seen = new Set<string>(); addedToMap.set(level, seen); }
        const key = `${tileX},${tileZ}`;
        if (seen.has(key)) { return; }
        seen.add(key);
        const bounds = getTileLatLngBounds({ tileX, tileZ, blocksPerTile: blocksPerTile(level) }, center, TILE_CONFIG.tileSize);
        const overlay = addTileOverlay(map, getTileUrl(worldId, level, tileX, tileZ), bounds, `tilesLevel${level}`);
        levels.tileStarted(level, key);
        overlay.once('load error', () => { levels.tileSettled(level, key); });
    }

    function loadVisible(): void {
        // Only the shown level and the underlay are requested; dedup prevents
        // re-fetching when the user returns to a level they already visited.
        const zoom = map.getZoom();
        const bounds = map.getBounds();
        levels.show(getActivePyramidLevel(zoom));
        for (const level of getLevelsToLoad(zoom)) {
            forEachTile(tileSpan(level, bounds), (tileX, tileZ) => { loadTile(level, tileX, tileZ); });
        }
        levels.requestsDone();
    }

    function prefetchView(viewCenter: L.LatLngExpression, zoom: number): void {
        // These are the same requests the map makes when it gets there
        const half = map.getSize().divideBy(2);
        const centerPoint = map.project(viewCenter, zoom);
        const target = leaflet().latLngBounds(map.unproject(centerPoint.subtract(half), zoom), map.unproject(centerPoint.add(half), zoom));
        for (const level of getLevelsToLoad(zoom)) {
            const added = addedToMap.get(level);
            forEachTile(tileSpan(level, target), (tileX, tileZ) => {
                const url = getTileUrl(worldId, level, tileX, tileZ);
                if (added?.has(`${tileX},${tileZ}`) || prefetched.has(url)) { return; }
                prefetched.add(url);
                const image = new Image();
                image.referrerPolicy = 'no-referrer';
                image.src = url;
            });
        }
    }

    // Runs while the map moves (flights, long drags), so a zoomed-out view
    // never stays empty; the underlay is a few big tiles, so this adds few requests.
    function loadUnderlay(bounds: L.LatLngBounds): void {
        forEachTile(tileSpan(UNDERLAY_LEVEL, bounds), (tileX, tileZ) => { loadTile(UNDERLAY_LEVEL, tileX, tileZ); });
    }

    map.on('moveend zoomend', loadVisible);
    map.on('zoomanim', (event: L.ZoomAnimEvent) => { prefetchView(event.center, event.zoom); });
    let lastUnderlayCheck = 0;
    map.on('move', () => {
        const now = performance.now();
        if (now - lastUnderlayCheck < UNDERLAY_MOVE_CHECK_MS) { return; }
        lastUnderlayCheck = now;
        loadUnderlay(map.getBounds());
    });

    return { loadVisible, prefetchView, loadUnderlay, dispose: levels.dispose };
}
