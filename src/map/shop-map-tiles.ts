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
import { isSyncingMove } from './map-camera.js';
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
/** Tiles beyond this many tiles outside the current viewport are pruned from the DOM (ADR-070) */
const PRUNE_MARGIN_TILES = 2;

/** Active tile overlay tracked for deduplication and off-screen DOM pruning */
interface ActiveTile {
    readonly tileX: number;
    readonly tileZ: number;
    readonly overlay: L.ImageOverlay;
}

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
 * Remove tiles from `level` that are no longer needed: all tiles when its pane
 * is hidden, or tiles outside `keep` (widened by `PRUNE_MARGIN_TILES`) when shown.
 * @param level - Pyramid level
 * @param tiles - Active tiles at that level
 * @param paneHidden - Whether the level's pane is hidden (`display: none`)
 * @param keep - Current viewport tile span at this level
 * @param onPrune - Called with each pruned tile's key
 */
function pruneLevelTiles(
    level: number,
    tiles: Map<string, ActiveTile>,
    paneHidden: boolean,
    keep: TileSpan | undefined,
    onPrune: (key: string) => void,
): void {
    if (level === UNDERLAY_LEVEL && !paneHidden) { return; }
    for (const [key, tile] of tiles) {
        const outside = paneHidden || (keep !== undefined && (
            tile.tileX < keep.minTileX - PRUNE_MARGIN_TILES
            || tile.tileX > keep.maxTileX + PRUNE_MARGIN_TILES
            || tile.tileZ < keep.minTileZ - PRUNE_MARGIN_TILES
            || tile.tileZ > keep.maxTileZ + PRUNE_MARGIN_TILES
        ));
        if (!outside) { continue; }
        tile.overlay.remove();
        tiles.delete(key);
        onPrune(key);
    }
}

/**
 * Prefetch tile images for `span` into the browser HTTP cache when not already active, missing, or prefetched
 * @param worldId - World id
 * @param level - Pyramid level
 * @param span - Tile span to prefetch
 * @param seen - Active, missing, and prefetched sets
 * @param seen.active - Active tile map for `level`
 * @param seen.missing - Missing tile keys for `level`
 * @param seen.prefetched - Prefetched URLs
 */
function prefetchSpan(
    worldId: string,
    level: number,
    span: TileSpan,
    seen: { readonly active?: ReadonlyMap<string, ActiveTile> | undefined; readonly missing?: ReadonlySet<string> | undefined; readonly prefetched: Set<string> },
): void {
    forEachTile(span, (tileX, tileZ) => {
        const key = `${tileX},${tileZ}`;
        const url = getTileUrl(worldId, level, tileX, tileZ);
        if (seen.active?.has(key) || seen.missing?.has(key) || seen.prefetched.has(url)) { return; }
        seen.prefetched.add(url);
        const image = new Image();
        image.referrerPolicy = 'no-referrer';
        image.src = url;
    });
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
    /** Tiles currently mounted on the map per level */
    const activeTiles = new Map<number, Map<string, ActiveTile>>();
    /** Tiles the server reported missing: never requested again in this session */
    const missingTiles = new Map<number, Set<string>>();
    /** Tile URLs already fetched ahead of a zoom, so they are not fetched twice */
    const prefetched = new Set<string>();

    const tileSpan = (level: number, bounds: L.LatLngBounds): TileSpan =>
        getTileRangeInView(toViewBounds(bounds), blocksPerTile(level), center, TILE_CONFIG.tileSize);

    function loadTile(level: number, tileX: number, tileZ: number): void {
        const key = `${tileX},${tileZ}`;
        if (missingTiles.get(level)?.has(key)) { return; }
        let seen = activeTiles.get(level);
        if (!seen) { seen = new Map<string, ActiveTile>(); activeTiles.set(level, seen); }
        if (seen.has(key)) { return; }
        const bounds = getTileLatLngBounds({ tileX, tileZ, blocksPerTile: blocksPerTile(level) }, center, TILE_CONFIG.tileSize);
        const overlay = addTileOverlay(map, getTileUrl(worldId, level, tileX, tileZ), bounds, `tilesLevel${level}`);
        seen.set(key, { tileX, tileZ, overlay });
        levels.tileStarted(level, key);
        overlay.once('load', () => { levels.tileSettled(level, key); });
        overlay.once('error', () => {
            seen.delete(key);
            let missing = missingTiles.get(level);
            if (!missing) { missing = new Set<string>(); missingTiles.set(level, missing); }
            missing.add(key);
            levels.tileSettled(level, key);
        });
    }

    function pruneOffscreen(bounds: L.LatLngBounds): void {
        for (const [level, tiles] of activeTiles) {
            const paneHidden = map.getPane(`tilesLevel${level}`)?.style.display === 'none';
            const keep = paneHidden ? undefined : tileSpan(level, bounds);
            pruneLevelTiles(level, tiles, paneHidden, keep, (key) => { levels.tileSettled(level, key); });
        }
    }

    function loadVisible(): void {
        // Only the shown level and the underlay are requested; off-screen tiles
        // are pruned from the DOM (revisiting them hits the browser HTTP cache, ADR-070).
        const zoom = map.getZoom();
        const bounds = map.getBounds();
        levels.show(getActivePyramidLevel(zoom));
        for (const level of getLevelsToLoad(zoom)) {
            forEachTile(tileSpan(level, bounds), (tileX, tileZ) => { loadTile(level, tileX, tileZ); });
        }
        levels.requestsDone();
        pruneOffscreen(bounds);
    }

    function prefetchView(viewCenter: L.LatLngExpression, zoom: number): void {
        // These are the same requests the map makes when it gets there
        const half = map.getSize().divideBy(2);
        const centerPoint = map.project(viewCenter, zoom);
        const target = leaflet().latLngBounds(map.unproject(centerPoint.subtract(half), zoom), map.unproject(centerPoint.add(half), zoom));
        for (const level of getLevelsToLoad(zoom)) {
            prefetchSpan(worldId, level, tileSpan(level, target), { active: activeTiles.get(level), missing: missingTiles.get(level), prefetched });
        }
    }

    // Runs while the map moves (flights, long drags), so a zoomed-out view
    // never stays empty; the underlay is a few big tiles, so this adds few requests.
    function loadUnderlay(bounds: L.LatLngBounds): void {
        forEachTile(tileSpan(UNDERLAY_LEVEL, bounds), (tileX, tileZ) => { loadTile(UNDERLAY_LEVEL, tileX, tileZ); });
    }

    map.on('moveend zoomend', () => { if (!isSyncingMove(map)) { loadVisible(); } });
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
