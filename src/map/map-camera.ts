/**
 * Who moves a map's view: the app (following a player, framing a route,
 * keeping the zoom in its limits) or the user (dragging, the wheel, a pinch,
 * a double click, the keys, a box zoom). Every view change the app makes
 * goes through {@link moveAsApp}; any other change that starts is the
 * user's, whatever gesture made it, and {@link onUserMove} hears it. So code
 * that moves a map on its own (the navigation map's follow mode) can give
 * way to the user without listening to each kind of gesture (ADR-065).
 *
 * @module map/map-camera
 */

import type * as L from 'leaflet';

/** The part of a Leaflet map this module uses */
type MapEvents = Pick<L.Map, 'on' | 'off' | 'once'>;

/** The part of a Leaflet map {@link setViewAsApp} uses */
type ViewedMap = MapEvents & Pick<L.Map, 'getCenter' | 'getZoom' | 'getMinZoom' | 'getMaxZoom' | 'project' | 'setView'> & { readonly options: Pick<L.MapOptions, 'zoomSnap'> };

/** A view less than this many pixels from the one asked for is the same view */
const SAME_VIEW_PX = 0.5;

/** The events a move starts with (a zoom fires both) */
const MOVE_STARTS = 'zoomstart movestart';

/** Maps the app is moving now, with how many of its moves are under way */
const appMoves = new WeakMap<object, number>();
/** Maps currently mirroring a linked pane's drag frame-by-frame (ADR-070) */
const syncingMoves = new WeakSet<object>();

/**
 * Whether `map` is currently receiving a mid-drag camera mirror from a linked pane.
 * Listeners on `moveend` (tile loading, marker virtualization) can skip work while
 * this is true and run once when the linked drag settles.
 * @param map - The map
 * @returns True during a synced mid-drag `setView`
 */
export function isSyncingMove(map: object): boolean {
    return syncingMoves.has(map);
}

/**
 * Mark one more of the app's moves under way on a map
 * @param map - The map
 */
function hold(map: object): void {
    appMoves.set(map, (appMoves.get(map) ?? 0) + 1);
}

/**
 * One of the app's moves on a map is over
 * @param map - The map
 */
function release(map: object): void {
    const depth = (appMoves.get(map) ?? 1) - 1;
    if (depth === 0) { appMoves.delete(map); } else { appMoves.set(map, depth); }
}

/**
 * Follow the move a call starts on a map: whether it started, and whether it ended since
 * @param map - The map
 * @returns What it saw so far; stop() stops watching
 */
function watchMove(map: MapEvents): { readonly started: () => boolean; readonly ended: () => boolean; readonly stop: () => void } {
    let started = false;
    let ended = false;
    const onStart = (): void => {
        started = true;
        ended = false;
    };
    const onEnd = (): void => { ended = started; };
    map.on(MOVE_STARTS, onStart);
    map.on('moveend', onEnd);
    return {
        started: () => started,
        ended: () => ended,
        stop: () => {
            map.off(MOVE_STARTS, onStart);
            map.off('moveend', onEnd);
        },
    };
}

/**
 * Change a map's view on the app's behalf: the moves this starts are not the
 * user's, until they end. Leaflet ends every view change with `moveend`, but
 * starts some later: an animated pan or flight ends after the call returned,
 * and an animated zoom (`setZoom`, `setMinZoom` raising the zoom, a
 * `fitBounds` that zooms) only starts in the next animation frame. So the
 * map stays the app's until the move it started ends; a call that started
 * nothing yet is given the next frame, Leaflet's, to start one (a call that
 * changes nothing, a no-op, is then over)
 * @param map - The map
 * @param move - Changes its view (setView, fitBounds, setMinZoom…)
 * @returns What `move` returns
 */
export function moveAsApp<T>(map: MapEvents, move: () => T): T {
    hold(map);
    const watch = watchMove(map);
    const settle = (): void => {
        if (watch.started() && !watch.ended()) {
            // Under way: the app's until it ends
            map.once('moveend', settle);
            return;
        }
        watch.stop();
        release(map);
    };
    let result: T;
    try {
        result = move();
    } catch (error: unknown) {
        // Nothing moves after a call that failed
        watch.stop();
        release(map);
        throw error;
    }
    if (watch.started()) {
        settle();
    } else {
        requestAnimationFrame(settle);
    }
    return result;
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
 * @returns True when the map's view actually moved
 */
export function setViewAsApp(map: ViewedMap, center: L.LatLngExpression, zoom: number): boolean {
    const target = reachableZoom(map, zoom);
    const shown = map.getZoom() === target && map.project(center, target).distanceTo(map.project(map.getCenter(), target)) < SAME_VIEW_PX;
    if (shown) { return false; }
    moveAsApp(map, () => map.setView(center, target, { animate: false }));
    return true;
}

/**
 * Mirror a linked pane's view mid-drag without triggering heavy `moveend` work
 * (tile loads, marker virtualization) on every drag frame (ADR-070).
 * @param map - Target map
 * @param center - Where its middle goes
 * @param zoom - The zoom wanted
 * @returns True when the map's view actually moved
 */
export function setViewDuringSync(map: ViewedMap, center: L.LatLngExpression, zoom: number): boolean {
    syncingMoves.add(map);
    try {
        return setViewAsApp(map, center, zoom);
    } finally {
        syncingMoves.delete(map);
    }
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
    map.on(MOVE_STARTS, onStart);
    return () => { map.off(MOVE_STARTS, onStart); };
}
