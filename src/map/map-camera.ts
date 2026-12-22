/**
 * Who moves a map's view: the app (following a player, framing a route,
 * keeping the zoom in its limits) or the user (dragging, the wheel, a pinch,
 * a double click, the keys, a box zoom). Every view change the app makes
 * goes through {@link moveAsApp}; any other change that starts is the
 * user's, whatever gesture made it, and {@link onUserMove} hears it. So code
 * that moves a map on its own (the navigation map's follow mode) can give
 * way to the user without listening to each kind of gesture (ADR-060).
 *
 * @module map/map-camera
 */

import type * as L from 'leaflet';

/** The part of a Leaflet map this module uses */
type MapEvents = Pick<L.Map, 'on' | 'off'>;

/** The part of a Leaflet map {@link setViewAsApp} uses */
type ViewedMap = Pick<L.Map, 'getCenter' | 'getZoom' | 'getMinZoom' | 'getMaxZoom' | 'project' | 'setView'> & { readonly options: Pick<L.MapOptions, 'zoomSnap'> };

/** A view less than this many pixels from the one asked for is the same view */
const SAME_VIEW_PX = 0.5;

/** Maps the app is moving now, with how deep the moves nest */
const appMoves = new WeakMap<object, number>();

/**
 * Change a map's view on the app's behalf: the moves this starts are not the user's
 * @param map - The map
 * @param move - Changes its view (setView, fitBounds, setMinZoom…)
 * @returns What `move` returns
 */
export function moveAsApp<T>(map: object, move: () => T): T {
    appMoves.set(map, (appMoves.get(map) ?? 0) + 1);
    try {
        return move();
    } finally {
        const depth = (appMoves.get(map) ?? 1) - 1;
        if (depth === 0) { appMoves.delete(map); } else { appMoves.set(map, depth); }
    }
}

/**
 * The zoom a map would take for a requested one: snapped to its zoom steps and within its limits (as Leaflet does)
 * @param map - The map
 * @param zoom - Requested zoom
 * @returns The zoom it would show
 */
export function reachableZoom(map: Pick<ViewedMap, 'getMinZoom' | 'getMaxZoom' | 'options'>, zoom: number): number {
    const snap = map.options.zoomSnap ?? 1;
    const snapped = snap > 0 ? Math.round(zoom / snap) * snap : zoom;
    return Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), snapped));
}

/**
 * Show a place at a zoom on the app's behalf, without animation; nothing
 * happens when the map shows it already (a camera following a player who
 * stands still sets the same view every frame: no move events, no redraws)
 * @param map - The map
 * @param center - Where its middle goes
 * @param zoom - The zoom wanted
 */
export function setViewAsApp(map: ViewedMap, center: L.LatLngExpression, zoom: number): void {
    const target = reachableZoom(map, zoom);
    const shown = map.getZoom() === target && map.project(center, target).distanceTo(map.project(map.getCenter(), target)) < SAME_VIEW_PX;
    if (shown) { return; }
    moveAsApp(map, () => map.setView(center, target, { animate: false }));
}

/**
 * Hear every move or zoom of a map that the user starts (one not made through {@link moveAsApp})
 * @param map - The map
 * @param listener - Called as the user starts moving or zooming the map (a zoom may call it twice: it starts a zoom and a move)
 * @returns Stops listening
 */
export function onUserMove(map: MapEvents, listener: () => void): () => void {
    const onStart = (): void => {
        if (!appMoves.has(map)) { listener(); }
    };
    map.on('zoomstart movestart', onStart);
    return () => { map.off('zoomstart movestart', onStart); };
}
