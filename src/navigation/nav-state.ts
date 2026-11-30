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
import type { VisibilityPoller } from '../polling/visibility-poller.js';
import type { RouteStop } from '../types.js';

/** Shared mutable state passed to all navigation module factories */
export interface NavState {
    map: L.Map | undefined;
    routePolyline: L.Polyline | undefined;
    playerToNextLine: L.Polyline | undefined;
    stopMarkers: L.Marker[];
    /** {@link completedSignature} of the completed stops when the stop markers were drawn */
    drawnCompleted: string;
    /** Stops not completed yet, in route order */
    /** Arrow on the navigating player */
    playerMarker: L.Marker | undefined;
    currentRoute: RouteStop[];
    /** Every stop on the map, completed ones included, in route order */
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
        drawnCompleted: '',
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
 * The completed stops' trade keys as one string, to tell whether they changed
 * @param completedKeys - Trade keys of the completed stops
 * @returns The keys, sorted and joined
 */
export function completedSignature(completedKeys: ReadonlySet<string>): string {
    return [...completedKeys].toSorted((a, b) => a.localeCompare(b)).join('\n');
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
