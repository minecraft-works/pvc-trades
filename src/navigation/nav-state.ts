/**
 * Runtime state of live navigation: the open navigation map and its layers,
 * the frame loop and the player feed subscription. Shared by the navigation modules;
 * nothing here is persisted (that is `stores/navigation-store.ts`).
 *
 * @module navigation/nav-state
 */

import type * as L from 'leaflet';

import { WORLDS } from '../constants/game.js';
import { removeMap } from '../map/leaflet.js';
import type { RouteStop } from '../routing/route-stop.js';
import type { NextStopLine } from './nav-next-stop-line.js';
import { createNavSession, type NavSession } from './nav-session.js';
import type { StopMarker } from './nav-stop-markers.js';

/** Shared mutable state passed to all navigation module factories */
export interface NavState {
    map: L.Map | undefined;
    routePolyline: L.Polyline | undefined;
    /** The line from the player's marker to the next stop: one per map (nav-next-stop-line.ts) */
    nextStopLine: NextStopLine | undefined;
    /** The stops' markers, by stop (nav-stop-markers.ts) */
    stopMarkers: Map<string, StopMarker>;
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
    /** The Route view shows the map: only then does it get a view, load tiles and run its frame loop */
    shown: boolean;
    /** The map has had its first view (framed on the player or the route); a map made while hidden waits for the Route view */
    framed: boolean;
    animationFrameId: number | undefined;
    /** Stops following the player feed; set while navigating */
    stopPlayerFeed: (() => void) | undefined;
    /** The navigation running (or the next one): what it learns while it runs, new at each start (nav-session.ts) */
    session: NavSession;
    /** The ring on the shop the player looks at in the game */
    lookMarker: L.Marker | undefined;
}

/**
 * Create initial NavState with default values
 * @returns Fresh NavState object with all fields at their defaults
 */
export function createNavState(): NavState {
    return {
        map: undefined,
        routePolyline: undefined,
        nextStopLine: undefined,
        stopMarkers: new Map(),
        drawnCompleted: '',
        playerMarker: undefined,
        currentRoute: [],
        currentWorldRoute: [],
        mapWorld: WORLDS.OVERWORLD,
        centerTileX: 0,
        centerTileZ: 0,
        shown: false,
        framed: false,
        animationFrameId: undefined,
        stopPlayerFeed: undefined,
        session: createNavSession(),
        lookMarker: undefined,
    };
}

/**
 * Start a navigation's session: whatever the last one learned is gone
 * @param state - Navigation state
 */
export function startNavSession(state: NavState): void {
    state.session.end();
    state.session = createNavSession();
}

/**
 * End the navigation: its session (its timers, what it showed), its map,
 * and its route; the next one starts from nothing
 * @param state - Navigation state
 */
export function endNavSession(state: NavState): void {
    state.session.end();
    state.session = createNavSession();
    destroyNavMap(state);
    state.currentRoute = [];
    state.currentWorldRoute = [];
    state.drawnCompleted = '';
    state.mapWorld = WORLDS.OVERWORLD;
    state.shown = false;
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
    for (const { marker } of state.stopMarkers.values()) { marker.remove(); }
    state.stopMarkers.clear();
}

/**
 * Remove the navigation map and everything on it
 * @param state - Navigation state
 */
export function destroyNavMap(state: NavState): void {
    clearRouteLayers(state);
    state.nextStopLine?.polyline.remove();
    state.nextStopLine = undefined;
    state.playerMarker?.remove();
    state.playerMarker = undefined;
    state.lookMarker?.remove();
    state.lookMarker = undefined;
    if (state.map) {
        try { removeMap(state.map); } catch { /* already removed */ }
    }
    state.map = undefined;
    state.framed = false;
}
