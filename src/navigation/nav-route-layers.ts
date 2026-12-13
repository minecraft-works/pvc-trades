/**
 * Route layers of the navigation map: the stop markers and route line,
 * redrawn when the route order or the completed stops change, and the line
 * from the player to the next stop.
 *
 * @module navigation/nav-route-layers
 */

import type * as L from 'leaflet';

import { leaflet } from '../map/leaflet.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import type { RouteStop } from '../routing/route-stop.js';
import { getTradeKey } from '../trade-key.js';
import { addRouteLine, type NavMapHandler } from './nav-map.js';
import { clearRouteLayers, completedSignature, type NavState } from './nav-state.js';

/** Style of the line from the player to the next stop */
const PLAYER_TO_NEXT_STYLE: L.PolylineOptions = { color: '#22c55e', weight: 3, opacity: 0.9, dashArray: '5, 8' };

/** Dependencies of {@link createNavRouteLayers} */
export interface NavRouteLayersDeps {
    navigationStore: {
        playerPosition: { x: number; y: number; z: number; world: string } | undefined;
        viewWorld: string;
    };
    routeProgress: {
        progress: { completedKeys: Set<string> };
    };
    navMapHandler: NavMapHandler;
    computeRoute: (origin?: { x: number; z: number; world: string }, excludeCompleted?: boolean) => RouteStop[];
    getAllCartStops: () => RouteStop[];
}

/** Public API */
export interface NavRouteLayers {
    recalculateRouteFromPlayer: () => void;
    updateRouteMarkersForCompletion: () => void;
    updatePlayerToNextLine: () => void;
}

/**
 * Whether two routes visit different places or in a different order
 * @param before - Previous route
 * @param after - New route
 * @returns True when the stops changed
 */
function stopsChanged(before: readonly RouteStop[], after: readonly RouteStop[]): boolean {
    return before.length !== after.length
        || after.some((stop, index) => {
            const old = before[index];
            return stop.x !== old?.x || stop.z !== old.z;
        });
}

/**
 * Create the route layer controls.
 * @param state - Shared navigation state
 * @param deps - Navigation store, map handler and route computation
 * @returns Route layer controls
 */
export function createNavRouteLayers(state: NavState, deps: NavRouteLayersDeps): NavRouteLayers {
    const { navigationStore, routeProgress } = deps;

    /**
     * Replace the stop markers and route line with ones for these stops
     * @param map - Navigation map
     * @param stops - Every stop in route order, completed ones included
     */
    function drawRoute(map: L.Map, stops: RouteStop[]): void {
        clearRouteLayers(state);
        if (stops.length === 0) { return; }
        const routePoints = deps.navMapHandler.createRouteMarkersUnified(
            stops, state.centerTileX, state.centerTileZ, routeProgress.progress.completedKeys,
        );
        if (routePoints.length > 0) { state.routePolyline = addRouteLine(map, routePoints); }
    }

    function recalculateRouteFromPlayer(): void {
        if (!state.map) { return; }
        const playerPos = navigationStore.playerPosition;

        state.currentRoute = deps.computeRoute(playerPos, true);
        // Every stop for display, the open ones in the same order as currentRoute (completed ones
        // first and unnumbered, or in their place in a static route); without a position the drawn order stays
        const allStopsOrdered = playerPos ? deps.computeRoute(playerPos, false) : state.currentWorldRoute;
        const completionChanged = completedSignature(routeProgress.progress.completedKeys) !== state.drawnCompleted;
        if (!completionChanged && !stopsChanged(state.currentWorldRoute, allStopsOrdered)) { return; }

        state.currentWorldRoute = allStopsOrdered;
        if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
            globalThis.__navCurrentWorldRoute = allStopsOrdered;
        }
        drawRoute(state.map, allStopsOrdered);
    }

    function updateRouteMarkersForCompletion(): void {
        if (!state.map) { return; }
        // Use optimized order for display; fall back to insertion order if no player position
        const playerPos = navigationStore.playerPosition;
        drawRoute(state.map, playerPos ? deps.computeRoute(playerPos, false) : deps.getAllCartStops());
    }

    function updatePlayerToNextLine(): void {
        const playerPos = navigationStore.playerPosition;
        if (!state.map || !playerPos) { return; }

        state.playerToNextLine?.remove();
        state.playerToNextLine = undefined;

        // The stop the distance and the arrival check aim at: the first open one of the route from the player
        const nextStop = state.currentRoute.find(stop =>
            stop.cartItem && !routeProgress.progress.completedKeys.has(getTradeKey(stop.cartItem.trade)),
        );
        if (!nextStop) { return; }

        const viewWorld = navigationStore.viewWorld;
        const toLatLng = (x: number, z: number, world: string): L.LatLngTuple => {
            const view = toViewCoords(x, z, world, viewWorld);
            const { lat, lng } = toLeafletCoordsRelative(view.x, view.z, state.centerTileX, state.centerTileZ, TILE_CONFIG.tileSize);
            return [lat, lng];
        };
        state.playerToNextLine = leaflet().polyline(
            [toLatLng(playerPos.x, playerPos.z, playerPos.world), toLatLng(nextStop.x, nextStop.z, nextStop.world)],
            PLAYER_TO_NEXT_STYLE,
        ).addTo(state.map);
    }

    return { recalculateRouteFromPlayer, updateRouteMarkersForCompletion, updatePlayerToNextLine };
}
