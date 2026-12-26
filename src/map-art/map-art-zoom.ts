/**
 * Pure maths of the Map Art viewer's zoom. The zoom stops at a fixed size of one
 * map pixel on the screen, so a larger picture (more maps) zooms in further than
 * a single map. The pan is an offset of the picture's centre from the stage's
 * centre.
 *
 * @module map-art/map-art-zoom
 */

/** Most CSS pixels one map pixel may cover */
export const MAX_PIXEL_SIZE = 16;
/** Factor of one wheel notch, key press or button */
export const ZOOM_STEP = 1.25;

/** Zoom and pan: the picture's scale over its fitted size, and its centre's offset in CSS pixels */
export interface ZoomView {
    readonly scale: number;
    readonly x: number;
    readonly y: number;
}

/** A size in CSS pixels */
export interface Size {
    readonly width: number;
    readonly height: number;
}

/** A point or an offset in CSS pixels */
export interface Point {
    readonly x: number;
    readonly y: number;
}

/** No zoom: the picture fitted */
export const FITTED: ZoomView = { scale: 1, x: 0, y: 0 };

/**
 * The largest zoom: one map pixel covers MAX_PIXEL_SIZE CSS pixels, never less than the fitted size
 * @param fittedWidth - The fitted picture's width in CSS pixels
 * @param pictureWidth - The picture's width in map pixels
 * @returns The scale, at least 1
 */
export function maxScale(fittedWidth: number, pictureWidth: number): number {
    if (fittedWidth <= 0 || pictureWidth <= 0) { return 1; }
    return Math.max(1, (MAX_PIXEL_SIZE * pictureWidth) / fittedWidth);
}

/**
 * Keep the picture on the stage: its centre may not leave the stage's by more than half the picture's size,
 * and a fitted picture stays centred
 * @param view - The wanted view
 * @param fitted - The fitted picture's size in CSS pixels
 * @param limit - The largest scale
 * @returns The view within limits
 */
export function clampView(view: ZoomView, fitted: Size, limit: number): ZoomView {
    const scale = Math.min(limit, Math.max(1, view.scale));
    if (scale <= 1) { return FITTED; }
    const reachX = (fitted.width * scale) / 2;
    const reachY = (fitted.height * scale) / 2;
    return { scale, x: Math.min(reachX, Math.max(-reachX, view.x)), y: Math.min(reachY, Math.max(-reachY, view.y)) };
}

/**
 * Zoom by a factor, keeping the picture's point under a pointer where it is
 * @param view - The current view
 * @param factor - Multiplies the scale
 * @param at - The pointer's offset from the stage's centre in CSS pixels
 * @param fitted - The fitted picture's size in CSS pixels
 * @param limit - The largest scale
 * @returns The new view
 */
export function zoomAt(view: ZoomView, factor: number, at: Point, fitted: Size, limit: number): ZoomView {
    const scale = Math.min(limit, Math.max(1, view.scale * factor));
    const ratio = scale / view.scale;
    return clampView({ scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }, fitted, limit);
}

/**
 * One map pixel's size on the screen
 * @param view - The view
 * @param fittedWidth - The fitted picture's width in CSS pixels
 * @param pictureWidth - The picture's width in map pixels
 * @returns CSS pixels per map pixel
 */
export function pixelSize(view: ZoomView, fittedWidth: number, pictureWidth: number): number {
    return pictureWidth <= 0 ? 0 : (fittedWidth * view.scale) / pictureWidth;
}
