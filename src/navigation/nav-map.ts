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

import { CSS_CLASSES } from '../constants.js';
import { debugMap } from '../debug.js';
import { leaflet } from '../map/leaflet.js';
import { isNether, toLeafletCoordsRelative } from '../map/map-math.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import type { TileRange } from '../map/tile-types.js';
import { renderToElement, replaceContent } from '../rendering/render.js';
import { buildMarkerContent, buildStopTooltip } from '../routing/navigation-helpers.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import { getTradeKey } from '../trade-key.js';
import type { RouteStop } from '../types.js';
import { shouldDisableAnimations } from '../types.js';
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
        progress: { completedKeys: Set<string> };
    };
    toggleStopCompletion: (stop: RouteStop, route: RouteStop[]) => void;
    onMapDrag: () => void;
}

/** Public API returned by the factory */
export interface NavMapHandler {
    /** Draw the route (every stop, completed ones included) on a new map of the view world */
    initNavigationMapDialog: (route: RouteStop[]) => void;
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
 * @param onMapDrag - Callback fired when the user starts dragging the map
 * @returns Configured Leaflet map instance
 */
function createNavLeafletMap(container: HTMLElement, onMapDrag: () => void): L.Map {
    const animationOptions = shouldDisableAnimations() ? {
        fadeAnimation: false,
        zoomAnimation: false,
        markerZoomAnimation: false,
    } : {};

    const map = leaflet().map(container, {
        crs: leaflet().CRS.Simple,
        minZoom: -5,
        maxZoom: 2,
        zoomControl: false,
        attributionControl: false,
        maxBoundsViscosity: 1,
        ...animationOptions,
    });

    map.createPane('tilesOverview').style.zIndex = '350';
    map.createPane('tilesDetail').style.zIndex = '360';
    leaflet().control.zoom({ position: 'bottomleft' }).addTo(map);

    map.on('dragstart', onMapDrag);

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
        const routePoints: L.LatLngExpression[] = [];
        state.stopMarkers = [];

        let incompleteIndex = 0;
        const viewWorld = deps.navigationStore.viewWorld;
        const viewIsNether = isNether(viewWorld);

        for (const stop of allStops) {
            const viewCoords = toViewCoords(stop.x, stop.z, stop.world, viewWorld);
            const { lat, lng } = toLeafletCoordsRelative(viewCoords.x, viewCoords.z, centerTileX, centerTileZ, TILE_CONFIG.tileSize);
            const isCompleted = Boolean(stop.cartItem && completedKeys.has(getTradeKey(stop.cartItem.trade)));

            if (!isCompleted) {
                routePoints.push([lat, lng]);
                incompleteIndex++;
            }

            const icon = createStopIcon({ stop, isCompleted, viewIsNether, displayIndex: isCompleted ? 0 : incompleteIndex });
            const marker = leaflet().marker([lat, lng], { icon })
                .bindTooltip(() => renderToElement(html`${buildStopTooltip(stop, isCompleted)}`), { permanent: false, direction: 'top', offset: [0, -STOP_MARKER_SIZE / 2] })
                .addTo(map);

            marker.on('click', () => deps.toggleStopCompletion(stop, allStops));
            state.stopMarkers.push(marker);
        }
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
        const { completedKeys } = deps.navigationStore.progress;
        state.currentRoute = route.filter(stop => !(stop.cartItem && completedKeys.has(getTradeKey(stop.cartItem.trade))));
        if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
            globalThis.__navCurrentRoute = state.currentRoute;
        }

        if (route.length === 0) {
            replaceContent(container, html`<p class="${CSS_CLASSES.CART_EMPTY}" style="text-align: center; padding: 20px; color: var(--color-text-muted);">No route to display</p>`);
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

        const map = createNavLeafletMap(container, () => deps.onMapDrag());
        state.map = map;
        exposeNavTestGlobals(state, tileRange);

        const routePoints = createRouteMarkersUnified(route, tileRange.centerTileX, tileRange.centerTileZ, completedKeys);
        state.routePolyline = addRouteLine(map, routePoints);

        // With every stop completed there is no route line: show the stops instead
        const fitPoints = routePoints.length > 0 ? routePoints : state.stopMarkers.map(marker => marker.getLatLng());
        map.fitBounds(leaflet().latLngBounds(fitPoints), { padding: [50, 50] });

        // Only request the tiles in view; panning and zooming load the rest
        loadNavMapTilesInView(map, {
            worldId: worldToShow,
            center: { tileX: tileRange.centerTileX, tileZ: tileRange.centerTileZ },
        });
    }

    return {
        initNavigationMapDialog,
        createRouteMarkersUnified,
        cleanupNavMap,
    };
}
