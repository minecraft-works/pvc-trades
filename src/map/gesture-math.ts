/**
 * Pointer gesture maths for panning and pinching a map.
 *
 * @module map/gesture-math
 */

/** A pointer position on screen */
export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
}

/** Where a set of pointers is and how far apart they are */
export interface PointerSpread {
    readonly center: ScreenPoint;
    /** Mean distance from the centre; 0 for a single pointer */
    readonly spread: number;
}

/**
 * Centre and spread of the pointers on screen.
 * @param points - Pointer positions
 * @returns Centre and mean distance from it
 *
 * @example
 * measurePointers([{ x: 0, y: 0 }, { x: 10, y: 0 }]) // { center: { x: 5, y: 0 }, spread: 5 }
 */
export function measurePointers(points: readonly ScreenPoint[]): PointerSpread {
    if (points.length === 0) { return { center: { x: 0, y: 0 }, spread: 0 }; }
    const x = points.reduce((sum, point) => sum + point.x, 0) / points.length;
    const y = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    const spread = points.length < 2
        ? 0
        : points.reduce((sum, point) => sum + Math.hypot(point.x - x, point.y - y), 0) / points.length;
    return { center: { x, y }, spread };
}

/**
 * How much a pinch zooms: the change in spread, in zoom levels (one level is a factor 2).
 * @param before - Spread at the previous step
 * @param after - Spread now
 * @returns Zoom change, 0 when either spread is too small to measure
 */
export function getPinchZoomDelta(before: number, after: number): number {
    if (before < 1 || after < 1) { return 0; }
    return Math.log2(after / before);
}

/** Most a press may move and still count as a tap, in pixels */
const TAP_SLOP_PX = 6;
/** Zoom levels per pixel of wheel scroll: one 100 px notch is a third of a level */
const WHEEL_ZOOM_PER_PX = 1 / 300;
/** Pixels per line for wheels that scroll by lines (Firefox) */
const WHEEL_LINE_PX = 16;

/**
 * Whether a press has moved too far to be a tap: it is a drag from here on.
 * @param origin - Where the press started
 * @param now - Where it is now
 * @returns True once it moved more than the tap slop
 */
export function isPastTapSlop(origin: ScreenPoint, now: ScreenPoint): boolean {
    return Math.hypot(now.x - origin.x, now.y - origin.y) > TAP_SLOP_PX;
}

/**
 * How much a mouse wheel zooms: scrolling down zooms out.
 * @param deltaY - The wheel event's vertical scroll
 * @param byLines - Whether it scrolls by lines rather than pixels
 * @returns Zoom change in levels
 */
export function getWheelZoomDelta(deltaY: number, byLines: boolean): number {
    const pixels = byLines ? deltaY * WHEEL_LINE_PX : deltaY;
    return -pixels * WHEEL_ZOOM_PER_PX;
}
