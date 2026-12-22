/**
 * Navigation map module — Leaflet map creation and route markers.
 *
 * Manages the Leaflet map used during live navigation:
 * - Map creation and teardown
 * - Unified route marker creation (completed/incomplete)
 * - Tiles in view (see nav-map-tiles.ts)
 *
 * Uses factory pattern to receive shared NavState + external deps.
 *
 * @module navigation/nav-map
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { CSS_CLASSES } from '../constants/selectors.js';
import { debugMap } from '../debug.js';
import { leaflet } from '../map/leaflet.js';
import { moveAsApp, onUserMove } from '../map/map-camera.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import { followMinZoom } from '../map/shop-map-session-view.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import type { TileRange } from '../map/tile-types.js';
import { isNether } from '../map/worlds.js';
import { shouldDisableAnimations } from '../rendering/animations.js';
import { renderToElement, replaceContent } from '../rendering/render.js';
import { buildMarkerContent, buildStopTooltip } from '../routing/navigation-helpers.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { RouteStop } from '../routing/route-stop.js';
import { getTradeKey } from '../trade-key.js';
import { getRouteTileRange, loadNavMapTilesInView } from './nav-map-tiles.js';
import { completedSignature, destroyNavMap, type NavState } from './nav-state.js';

/** Style of the dashed line along the route */
const ROUTE_LINE_STYLE: L.PolylineOptions = { color: '#3b82f6', weight: 3, opacity: 0.8, dashArray: '10, 5' };
/** Route stop marker, in pixels */
const STOP_MARKER_SIZE = 36;

// ============================================================================
// Dependencies and handler interfaces
// ============================================================================

/** Dependencies injected by main.ts */
export interface NavMapDeps {
    navigationStore: {
        viewWorld: string;
    };
    routeProgress: {
        progress: { completedKeys: Set<string> };
    };
    toggleStopCompletion: (stop: RouteStop, route: RouteStop[]) => void;
    /** The user started moving or zooming the map, by any gesture (map/map-camera.ts) */
    onUserMove: () => void;
    /** Centre the map on the player when following them */
    centerMapOnPlayer: () => boolean;
    /** Draw what belongs to the player on a map that has its view: their marker, the line to the next stop, the game's extras */
    drawPlayerLayers: () => void;
}

/** Public API returned by the factory */
export interface NavMapHandler {
    /** Draw the route (every stop, completed ones included) on a new map of the view world; it gets its view once the Route view shows it */
    initNavigationMapDialog: (route: RouteStop[]) => void;
    /** The Route view shows the map: give it its first view, or measure it again and follow the player again */
    frameNavMap: () => void;
    createRouteMarkersUnified: (
        allStops: RouteStop[],
        centerTileX: number,
        centerTileZ: number,
        completedKeys: Set<string>,
    ) => L.LatLngExpression[];
    cleanupNavMap: () => void;
}

/**
 * Draw the dashed route line
 * @param map - Navigation map
 * @param points - Points of the route
 * @returns The line, on the map
 */
export function addRouteLine(map: L.Map, points: L.LatLngExpression[]): L.Polyline {
    return leaflet().polyline(points, ROUTE_LINE_STYLE).addTo(map);
}

/**
 * Create a Leaflet map configured for navigation
 * @param container - DOM element to mount the Leaflet map into
 * @param handleUserMove - Callback fired when the user starts moving or zooming the map
 * @returns Configured Leaflet map instance
 */
function createNavLeafletMap(container: HTMLElement, handleUserMove: () => void): L.Map {
    const animationOptions = shouldDisableAnimations() ? {
        fadeAnimation: false,
        zoomAnimation: false,
        markerZoomAnimation: false,
    } : {};

    const map = leaflet().map(container, {
        crs: leaflet().CRS.Simple,
        maxZoom: 2,
        zoomControl: false,
        attributionControl: false,
        maxBoundsViscosity: 1,
        ...animationOptions,
    });

    followMinZoom(map);
    map.createPane('tilesOverview').style.zIndex = '350';
    map.createPane('tilesDetail').style.zIndex = '360';

    // Any move the app does not make is the user's: a drag, the wheel, a pinch, the keys
    onUserMove(map, handleUserMove);

    return map;
}

/**
 * Expose navigation map globals for E2E testing. `__navMap` and `__leafletMap`
 * are documented for inspection; the rest only exist in the dev server and
 * `--mode e2e` builds (ADR-003).
 * @param state - Shared mutable NavState
 * @param tileRange - The tile range calculated for the current route
 */
function exposeNavTestGlobals(state: NavState, tileRange: TileRange): void {
    globalThis.__navMap = state.map;
    globalThis.__leafletMap = state.map;
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
        globalThis.__navMapWorld = state.mapWorld;
        globalThis.__navMapCenterTileX = tileRange.centerTileX;
        globalThis.__navMapCenterTileZ = tileRange.centerTileZ;
        globalThis.__navCurrentWorldRoute = state.currentWorldRoute;
    }
}

/**
 * Marker for one route stop: its number, or a check when done
 * @param options - Stop and how to show it
 * @param options.stop - Route stop
 * @param options.isCompleted - Whether the stop is done
 * @param options.displayIndex - Number shown on the marker
 * @param options.viewIsNether - Whether the map shows the nether
 * @returns Marker icon
 */
function createStopIcon(options: { stop: RouteStop; isCompleted: boolean; displayIndex: number; viewIsNether: boolean }): L.DivIcon {
    const { stop, isCompleted, displayIndex, viewIsNether } = options;
    const netherClass = stop.isNether ? ' nav-route-marker--nether' : '';
    const crossWorldClass = stop.isNether === viewIsNether ? '' : ' nav-route-marker--cross-world';
    const completedClass = isCompleted ? ' nav-route-marker--completed' : '';
    return leaflet().divIcon({
        className: `nav-route-marker${netherClass}${crossWorldClass}${completedClass}`,
        html: buildMarkerContent(isCompleted, displayIndex, stop.isNether),
        iconSize: [STOP_MARKER_SIZE, STOP_MARKER_SIZE],
        iconAnchor: [STOP_MARKER_SIZE / 2, STOP_MARKER_SIZE / 2],
    });
}

/**
 * Whether a stop's trade is done
 * @param stop - Route stop
 * @param completedKeys - Keys of the completed trades
 * @returns True when its trade is among them
 */
function isStopCompleted(stop: RouteStop, completedKeys: ReadonlySet<string>): boolean {
    return Boolean(stop.cartItem && completedKeys.has(getTradeKey(stop.cartItem.trade)));
}

/**
 * Put a stop's marker on the map, with its tooltip
 * @param map - Navigation map
 * @param latLng - Where it goes
 * @param icon - Options of its icon
 * @returns The marker, on the map
 */
function addStopMarker(map: L.Map, latLng: L.LatLngTuple, icon: Parameters<typeof createStopIcon>[0]): L.Marker {
    return leaflet().marker(latLng, { icon: createStopIcon(icon) })
        .bindTooltip(() => renderToElement(html`${buildStopTooltip(icon.stop, icon.isCompleted)}`), { permanent: false, direction: 'top', offset: [0, -STOP_MARKER_SIZE / 2] })
        .addTo(map);
}

/** How {@link drawStops} draws the stops */
interface DrawStopsOptions {
    /** Tile the map's coordinates are relative to */
    readonly centerTileX: number;
    readonly centerTileZ: number;
    readonly completedKeys: ReadonlySet<string>;
    /** World the map shows */
    readonly viewWorld: string;
    /** A stop's marker was clicked */
    readonly onClick: (stop: RouteStop) => void;
}

/**
 * Draw every stop: numbered in route order, a check when done
 * @param map - Navigation map
 * @param stops - Route stops, completed ones included
 * @param options - Map centre, progress, view world and click handler
 * @returns The route line's points (stops not done yet) and every stop's marker
 */
function drawStops(map: L.Map, stops: readonly RouteStop[], options: DrawStopsOptions): { routePoints: L.LatLngExpression[]; markers: L.Marker[] } {
    const { centerTileX, centerTileZ, completedKeys, viewWorld } = options;
    const routePoints: L.LatLngExpression[] = [];
    const markers: L.Marker[] = [];
    const viewIsNether = isNether(viewWorld);
    let incompleteIndex = 0;
    for (const stop of stops) {
        const viewCoords = toViewCoords(stop.x, stop.z, stop.world, viewWorld);
        const { lat, lng } = toLeafletCoordsRelative(viewCoords.x, viewCoords.z, centerTileX, centerTileZ, TILE_CONFIG.tileSize);
        const isCompleted = isStopCompleted(stop, completedKeys);
        if (!isCompleted) {
            routePoints.push([lat, lng]);
            incompleteIndex++;
        }
        const marker = addStopMarker(map, [lat, lng], { stop, isCompleted, viewIsNether, displayIndex: isCompleted ? 0 : incompleteIndex });
        marker.on('click', () => { options.onClick(stop); });
        // A stop's marker is focusable: Enter toggles it as a click does (Leaflet only opens popups on it)
        marker.on('keypress', (event: L.LeafletKeyboardEvent) => {
            if (event.originalEvent.key === 'Enter') { options.onClick(stop); }
        });
        markers.push(marker);
    }
    return { routePoints, markers };
}

/**
 * Say there is no route instead of drawing a map
 * @param container - The map's container
 */
function showNoRoute(container: HTMLElement): void {
    replaceContent(container, html`<p class="${CSS_CLASSES.CART_EMPTY}" style="text-align: center; padding: 20px; color: var(--color-text-muted);">No route to display</p>`);
}

/**
 * Fit the map to the route line, or to the stops when every stop is done (no line)
 * @param map - Navigation map
 * @param state - Its route line and stop markers
 */
function fitRoute(map: L.Map, state: Pick<NavState, 'routePolyline' | 'stopMarkers'>): void {
    const line = state.routePolyline?.getBounds();
    const bounds = line?.isValid() === true ? line : leaflet().latLngBounds(state.stopMarkers.map(marker => marker.getLatLng()));
    if (!bounds.isValid()) { return; }
    moveAsApp(map, () => map.fitBounds(bounds, { padding: [50, 50] }));
}

/**
 * Give the map its view when the Route view shows it: the first time on the
 * player when following them (else the whole route), with the player's
 * layers and the tiles of that view; after that, measure it again (hidden,
 * it kept its old size) and follow the player again
 * @param state - Shared navigation state
 * @param deps - Centring on the player and drawing their layers
 */
function frameNavMap(state: NavState, deps: Pick<NavMapDeps, 'centerMapOnPlayer' | 'drawPlayerLayers'>): void {
    const map = state.map;
    // A hidden map has no size to frame anything in, and shows no tiles: it waits for the Route view
    if (!map || !state.shown) { return; }
    map.invalidateSize();
    if (state.framed) {
        deps.centerMapOnPlayer();
        return;
    }
    state.framed = true;
    if (!deps.centerMapOnPlayer()) { fitRoute(map, state); }
    deps.drawPlayerLayers();
    loadNavMapTilesInView(map, {
        worldId: state.mapWorld,
        center: { tileX: state.centerTileX, tileZ: state.centerTileZ },
        isShown: () => state.shown,
    });
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create the navigation map handler.
 *
 * @param state  Shared mutable NavState (same reference passed to all nav modules)
 * @param deps   Callbacks and stores from main.ts
 * @returns Handler object with nav map lifecycle and rendering functions
 */
export function createNavMapHandler(state: NavState, deps: NavMapDeps): NavMapHandler {

    function cleanupNavMap(): void {
        destroyNavMap(state);
    }

    function createRouteMarkersUnified(
        allStops: RouteStop[],
        centerTileX: number,
        centerTileZ: number,
        completedKeys: Set<string>,
    ): L.LatLngExpression[] {
        const map = state.map;
        if (!map) { return []; }
        const { routePoints, markers } = drawStops(map, allStops, {
            centerTileX, centerTileZ, completedKeys,
            viewWorld: deps.navigationStore.viewWorld,
            onClick: (stop) => { deps.toggleStopCompletion(stop, allStops); },
        });
        state.stopMarkers = markers;
        state.drawnCompleted = completedSignature(completedKeys);
        return routePoints;
    }

    function initNavigationMapDialog(route: RouteStop[]): void {
        const container = document.querySelector('#nav-dialog-map-container');
        if (!(container instanceof HTMLElement)) {
            debugMap('Map container not found');
            return;
        }

        cleanupNavMap();
        const { completedKeys } = deps.routeProgress.progress;
        state.currentRoute = route.filter(stop => !isStopCompleted(stop, completedKeys));
        if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
            globalThis.__navCurrentRoute = state.currentRoute;
        }

        if (route.length === 0) {
            showNoRoute(container);
            state.currentWorldRoute = [];
            debugMap('Empty route, no map displayed');
            return;
        }

        container.replaceChildren();
        // Markers, route and tiles all show the view world, whatever world the player is in
        const worldToShow = deps.navigationStore.viewWorld;
        state.mapWorld = worldToShow;
        // Use optimized route order for display rather than unordered cart insertion order
        state.currentWorldRoute = route;

        const tileRange = getRouteTileRange(route, worldToShow);
        state.centerTileX = tileRange.centerTileX;
        state.centerTileZ = tileRange.centerTileZ;

        const map = createNavLeafletMap(container, () => { deps.onUserMove(); });
        state.map = map;
        exposeNavTestGlobals(state, tileRange);

        const routePoints = createRouteMarkersUnified(route, tileRange.centerTileX, tileRange.centerTileZ, completedKeys);
        state.routePolyline = addRouteLine(map, routePoints);
        frameNavMap(state, deps);
    }

    return {
        frameNavMap: () => { frameNavMap(state, deps); },
        initNavigationMapDialog,
        createRouteMarkersUnified,
        cleanupNavMap,
    };
}
