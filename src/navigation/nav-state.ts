/**
 * Runtime state of live navigation: the open navigation map and its layers,
 * the frame loop and the player polling. Shared by the navigation modules;
 * nothing here is persisted (that is `stores/navigation-store.ts`).
 *
 * @module navigation/nav-state
 */

import type * as L from 'leaflet';

import { WORLDS } from '../constants.js';
import { removeMap } from '../map/leaflet.js';
import { getTradeKey } from '../map/map-math.js';
import type { VisibilityPoller } from '../polling/visibility-poller.js';
import type { RouteStop } from '../types.js';

/** Shared mutable state passed to all navigation module factories */
export interface NavState {
    map: L.Map | undefined;
    routePolyline: L.Polyline | undefined;
    playerToNextLine: L.Polyline | undefined;
    stopMarkers: L.Marker[];
    /** Number of completed stops when the stop markers were drawn */
    drawnCompletedCount: number;
    /** Arrow on the navigating player */
    playerMarker: L.Marker | undefined;
    currentRoute: RouteStop[];
    currentWorldRoute: RouteStop[];
    mapWorld: string;
    centerTileX: number;
    centerTileZ: number;
    animationFrameId: number | undefined;
    /** Polls the player's position while navigating */
    poller: VisibilityPoller | undefined;
}

/**
 * Create initial NavState with default values
 * @returns Fresh NavState object with all fields at their defaults
 */
export function createNavState(): NavState {
    return {
        map: undefined,
        routePolyline: undefined,
        playerToNextLine: undefined,
        stopMarkers: [],
        drawnCompletedCount: 0,
        playerMarker: undefined,
        currentRoute: [],
        currentWorldRoute: [],
        mapWorld: WORLDS.OVERWORLD,
        centerTileX: 0,
        centerTileZ: 0,
        animationFrameId: undefined,
        poller: undefined,
    };
}

/**
 * Remove the route line and the stop markers from the map
 * @param state - Navigation state
 */
export function clearRouteLayers(state: NavState): void {
    state.routePolyline?.remove();
    state.routePolyline = undefined;
    for (const marker of state.stopMarkers) { marker.remove(); }
    state.stopMarkers = [];
}

/**
 * Remove the navigation map and everything on it
 * @param state - Navigation state
 */
export function destroyNavMap(state: NavState): void {
    clearRouteLayers(state);
    state.playerToNextLine?.remove();
    state.playerToNextLine = undefined;
    state.playerMarker?.remove();
    state.playerMarker = undefined;
    if (state.map) {
        try { removeMap(state.map); } catch { /* already removed */ }
    }
    state.map = undefined;
}
