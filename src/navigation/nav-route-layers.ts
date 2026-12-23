/**
 * Route layers of the navigation map: the stop markers and route line,
 * updated in place when the route order or the completed stops change, and
 * where the line from the player to the next stop ends (nav-next-stop-line.ts).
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
import { aimNextStopLine } from './nav-next-stop-line.js';
import { clearRouteLayers, completedSignature, type NavState } from './nav-state.js';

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
}

/** Public API */
export interface NavRouteLayers {
    recalculateRouteFromPlayer: () => void;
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
     * Bring the stop markers and route line up to date with these stops, in place
     * @param map - Navigation map
     * @param stops - Every stop in route order, completed ones included
     */
    function drawRoute(map: L.Map, stops: RouteStop[]): void {
        if (stops.length === 0) {
            clearRouteLayers(state);
            return;
        }
        const routePoints = deps.navMapHandler.createRouteMarkersUnified(
            stops, state.centerTileX, state.centerTileZ, routeProgress.progress.completedKeys,
        );
        if (state.routePolyline) {
            state.routePolyline.setLatLngs(routePoints);
        } else {
            state.routePolyline = addRouteLine(map, routePoints);
        }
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

    /** Aim the line to the next stop at the first open stop of the route; it starts at the player's marker */
    function updatePlayerToNextLine(): void {
        const map = state.map;
        const marker = state.playerMarker;
        if (!map || !marker) { return; }

        // The stop the distance and the arrival check aim at: the first open one of the route from the player
        const nextStop = state.currentRoute.find(stop =>
            stop.cartItem && !routeProgress.progress.completedKeys.has(getTradeKey(stop.cartItem.trade)),
        );
        const to = nextStop ? toViewLatLng(nextStop) : undefined;
        state.nextStopLine = aimNextStopLine(state.nextStopLine, { map, to, from: marker.getLatLng() });
    }

    /**
     * Where a stop is on the map, in the world it shows
     * @param stop - The stop
     * @returns Its point
     */
    function toViewLatLng(stop: RouteStop): L.LatLng {
        const view = toViewCoords(stop.x, stop.z, stop.world, navigationStore.viewWorld);
        const { lat, lng } = toLeafletCoordsRelative(view.x, view.z, state.centerTileX, state.centerTileZ, TILE_CONFIG.tileSize);
        return leaflet().latLng(lat, lng);
    }

    return { recalculateRouteFromPlayer, updatePlayerToNextLine };
}
