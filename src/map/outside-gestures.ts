/**
 * Pan and pinch the round shop map from anywhere on the screen.
 *
 * Leaflet only listens to its own (round) container. On a phone the map is
 * small, so gestures that start on the dark area around it also move the
 * map: one finger pans, two fingers pinch-zoom (also with one finger on the
 * map and one outside), and the mouse wheel zooms on desktop. A single tap
 * outside still closes the dialog (see `setupDialogBackdropClose`); after a
 * drag or pinch it doesn't.
 *
 * @module map/outside-gestures
 */

import type * as L from 'leaflet';

import { getPinchZoomDelta, getWheelZoomDelta, isPastTapSlop, measurePointers, type PointerSpread, type ScreenPoint } from './gesture-math.js';
import { leaflet } from './leaflet.js';

/**
 * Move the map so the spot under `from` ends up under `to`, zoomed by `zoomDelta`.
 * @param map - Leaflet map
 * @param from - Container point at the previous step
 * @param to - Container point now
 * @param zoomDelta - Zoom change
 */
function moveMap(map: L.Map, from: L.Point, to: L.Point, zoomDelta: number): void {
    if (zoomDelta === 0) {
        map.panBy(from.subtract(to), { animate: false });
        return;
    }
    const zoom = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), map.getZoom() + zoomDelta));
    const anchor = map.containerPointToLatLng(from);
    const center = map.project(anchor, zoom).subtract(to.subtract(map.getSize().divideBy(2)));
    map.setView(map.unproject(center, zoom), zoom, { animate: false });
}

/** A gesture that started outside the map and moves it */
interface OutsideGesture {
    readonly map: L.Map;
    /** Where it started: it moves the map once it leaves the tap slop */
    readonly origin: ScreenPoint;
    /** The map's box when it started */
    readonly rect: DOMRect;
    /** The pointers at the last step */
    last: PointerSpread;
    /** How many pointers were down at the last step */
    count: number;
    /** Whether it dragged or pinched (so its release is not a tap) */
    moved: boolean;
}

/** What the listeners share while the map is open */
interface GestureState {
    /** Every pointer that is down, wherever it started */
    readonly pointers: Map<number, ScreenPoint>;
    /** Set while a gesture that started outside the map moves it */
    gesture: OutsideGesture | undefined;
    /** The animation frame that moves the map next */
    frame: number | undefined;
    /** Swallow the next click on the backdrop: it ends a drag or pinch */
    suppressClick: boolean;
}

/**
 * A screen point in the map container's coordinates
 * @param point - Point on screen
 * @param rect - The map container's box
 * @returns Container point
 */
function toContainer(point: ScreenPoint, rect: DOMRect): L.Point {
    return leaflet().point(point.x - rect.left, point.y - rect.top);
}

/**
 * Move the map along with the pointers since the last step (one animation frame)
 * @param state - Gesture state
 */
function step(state: GestureState): void {
    state.frame = undefined;
    const { gesture, pointers } = state;
    if (!gesture) { return; }
    const now = measurePointers([...pointers.values()]);
    // A finger added or lifted: measure from here on, without a jump
    if (pointers.size !== gesture.count) {
        gesture.count = pointers.size;
        gesture.last = now;
        return;
    }
    const zoomDelta = pointers.size >= 2 ? getPinchZoomDelta(gesture.last.spread, now.spread) : 0;
    moveMap(gesture.map, toContainer(gesture.last.center, gesture.rect), toContainer(now.center, gesture.rect), zoomDelta);
    gesture.last = now;
}

/**
 * Start moving the map with the pointers that are down
 * @param state - Gesture state
 * @param map - The open map
 */
function startGesture(state: GestureState, map: L.Map): void {
    // Leaflet's own drag or pinch (a finger already on the map) would fight this one
    map.dragging.disable();
    map.touchZoom.disable();
    const now = measurePointers([...state.pointers.values()]);
    const rect = map.getContainer().getBoundingClientRect();
    const count = state.pointers.size;
    state.gesture = { map, rect, count, origin: now.center, last: now, moved: count >= 2 };
}

/**
 * End the gesture: the last pointer is up
 * @param state - Gesture state
 */
function endGesture(state: GestureState): void {
    if (!state.gesture) { return; }
    const { map, moved } = state.gesture;
    state.gesture = undefined;
    if (state.frame !== undefined) { cancelAnimationFrame(state.frame); state.frame = undefined; }
    map.dragging.enable();
    map.touchZoom.enable();
    // The release after a drag or pinch is not a tap on the backdrop
    state.suppressClick = moved;
}

/**
 * Follow a pointer that moved, and move the map once the gesture leaves the tap slop
 * @param state - Gesture state
 * @param event - The pointer's move
 */
function onPointerMove(state: GestureState, event: PointerEvent): void {
    const { pointers, gesture } = state;
    if (!pointers.has(event.pointerId)) { return; }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!gesture) { return; }
    gesture.moved ||= isPastTapSlop(gesture.origin, measurePointers([...pointers.values()]).center);
    if (gesture.moved) { state.frame ??= requestAnimationFrame(() => { step(state); }); }
}

/**
 * Zoom around the pointer with the mouse wheel on the backdrop
 * @param dialog - Map dialog
 * @param getMap - Current Leaflet map, if open
 * @param signal - Removes the listener when aborted
 */
function listenForWheel(dialog: HTMLDialogElement, getMap: () => L.Map | undefined, signal: AbortSignal): void {
    dialog.addEventListener('wheel', event => {
        const map = getMap();
        if (event.target !== dialog || !map) { return; }
        event.preventDefault();
        const point = toContainer({ x: event.clientX, y: event.clientY }, map.getContainer().getBoundingClientRect());
        moveMap(map, point, point, getWheelZoomDelta(event.deltaY, event.deltaMode === WheelEvent.DOM_DELTA_LINE));
    }, { passive: false, signal });
}

/**
 * Let gestures that start outside the round map move it.
 * @param dialog - Map dialog
 * @param getMap - Current Leaflet map, if open
 * @param signal - Removes the listeners when aborted (the map closed)
 */
export function setupOutsideGestures(dialog: HTMLDialogElement, getMap: () => L.Map | undefined, signal: AbortSignal): void {
    const state: GestureState = { pointers: new Map(), gesture: undefined, frame: undefined, suppressClick: false };
    const options = { capture: true, signal };

    document.addEventListener('pointerdown', event => {
        state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        state.suppressClick = false;
        if (!dialog.open) { return; }
        if (state.gesture) {
            state.gesture.moved ||= state.pointers.size >= 2;
            return;
        }
        // Only presses on the dialog itself: the backdrop and around the round map
        const map = getMap();
        if (event.target !== dialog || !map) { return; }
        dialog.setPointerCapture(event.pointerId);
        startGesture(state, map);
    }, options);
    document.addEventListener('pointermove', event => { onPointerMove(state, event); }, options);

    const release = (event: PointerEvent): void => {
        state.pointers.delete(event.pointerId);
        if (state.gesture && state.pointers.size === 0) { endGesture(state); }
    };
    document.addEventListener('pointerup', release, options);
    document.addEventListener('pointercancel', release, options);

    dialog.addEventListener('click', event => {
        if (!state.suppressClick) { return; }
        state.suppressClick = false;
        event.stopImmediatePropagation();
    }, options);
    listenForWheel(dialog, getMap, signal);
}
