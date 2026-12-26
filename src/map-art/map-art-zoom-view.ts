/**
 * Zoom and pan of the Map Art viewer's picture: the wheel (or pinch) zooms at the pointer, dragging pans,
 * double-click zooms in or back, + − 0 on the keyboard. The picture zooms to a fixed size of one map pixel
 * on the screen, so a larger picture zooms in further (map-art-zoom.ts). Lazy, with the viewer.
 *
 * @module map-art/map-art-zoom-view
 */
import { clampView, FITTED, maxScale, pixelSize, ZOOM_STEP, zoomAt, type ZoomView } from './map-art-zoom.js';

/** The stage's parts the zoom works on */
interface Parts {
    readonly stage: HTMLElement;
    readonly frame: HTMLElement;
    readonly canvas: HTMLCanvasElement;
    readonly badge: HTMLButtonElement | null;
}

/** The zoom of the open picture */
let view: ZoomView = FITTED;
/** Pointers pressed on the stage, for dragging and pinching */
const pointers = new Map<number, { x: number; y: number }>();
/** Distance between two pointers when a pinch last moved */
let pinchSpan = 0;

/**
 * The stage's parts, if the viewer shows a picture
 * @param dialog - The viewer
 * @returns The parts
 */
function parts(dialog: HTMLElement): Parts | undefined {
    const stage = dialog.querySelector<HTMLElement>('.map-art-viewer-stage');
    const frame = dialog.querySelector<HTMLElement>('.map-art-viewer-frame');
    const canvas = dialog.querySelector<HTMLCanvasElement>('canvas.map-art-viewer-picture');
    if (!stage || !frame || !canvas) { return undefined; }
    return { stage, frame, canvas, badge: dialog.querySelector<HTMLButtonElement>('.map-art-viewer-zoom') };
}

/**
 * The picture's fitted size, which the zoom does not change
 * @param frame - The picture's frame
 * @returns Size in CSS pixels
 */
function fittedSize(frame: HTMLElement): { width: number; height: number } {
    return { width: frame.offsetWidth, height: frame.offsetHeight };
}

/**
 * Show a view: move and scale the frame, and say how large a map pixel is
 * @param found - The stage's parts
 * @param next - The view
 */
function apply(found: Parts, next: ZoomView): void {
    view = next;
    const zoomed = view.scale > 1;
    found.frame.style.transform = zoomed ? `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})` : '';
    found.stage.classList.toggle('map-art-viewer-stage--zoomed', zoomed);
    if (found.badge) {
        found.badge.hidden = !zoomed;
        const size = pixelSize(view, fittedSize(found.frame).width, found.canvas.width);
        found.badge.textContent = `${String(Math.round(size * 10) / 10)}\u00D7`;
    }
}

/**
 * The pointer's offset from the stage's centre
 * @param stage - The stage
 * @param point - Client coordinates
 * @returns Offset in CSS pixels
 */
function fromCentre(stage: HTMLElement, point: { x: number; y: number }): { x: number; y: number } {
    const box = stage.getBoundingClientRect();
    return { x: point.x - (box.left + box.width / 2), y: point.y - (box.top + box.height / 2) };
}

/**
 * Zoom by a factor around a point
 * @param found - The stage's parts
 * @param factor - Multiplies the scale
 * @param at - The point in client coordinates; the stage's centre without one
 */
function zoomBy(found: Parts, factor: number, at?: { x: number; y: number }): void {
    const fitted = fittedSize(found.frame);
    const limit = maxScale(fitted.width, found.canvas.width);
    apply(found, zoomAt(view, factor, at ? fromCentre(found.stage, at) : { x: 0, y: 0 }, fitted, limit));
}

/**
 * Whether an event belongs to the picture's stage rather than one of its buttons
 * @param event - The event
 * @returns True on the stage
 */
function onStage(event: Event): boolean {
    return event.target instanceof Element && event.target.closest('.map-art-viewer-stage') !== null && event.target.closest('button') === null;
}

/**
 * The wheel zooms at the pointer
 * @param dialog - The viewer
 * @param event - The wheel
 */
function onWheel(dialog: HTMLElement, event: WheelEvent): void {
    const found = parts(dialog);
    if (!found || !onStage(event)) { return; }
    event.preventDefault();
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1;
    zoomBy(found, ZOOM_STEP ** (-(event.deltaY * lines) / 100), { x: event.clientX, y: event.clientY });
}

/**
 * Distance between the first two pointers
 * @returns Pixels
 */
function span(): number {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}

/**
 * Pointer pressed: starts a drag, or with a second finger a pinch
 * @param dialog - The viewer
 * @param event - The pointer
 */
function onPointerDown(dialog: HTMLElement, event: PointerEvent): void {
    const found = parts(dialog);
    if (!found || !onStage(event) || (event.pointerType === 'mouse' && event.button !== 0)) { return; }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    found.stage.setPointerCapture(event.pointerId);
    pinchSpan = span();
}

/**
 * Pointer moved: drags the picture, or pinches
 * @param dialog - The viewer
 * @param event - The pointer
 */
function onPointerMove(dialog: HTMLElement, event: PointerEvent): void {
    const previous = pointers.get(event.pointerId);
    const found = parts(dialog);
    if (!previous || !found) { return; }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2) {
        const now = span();
        const [a, b] = [...pointers.values()];
        if (pinchSpan > 0 && now > 0 && a && b) { zoomBy(found, now / pinchSpan, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); }
        pinchSpan = now;
        return;
    }
    if (view.scale <= 1) { return; }
    const fitted = fittedSize(found.frame);
    apply(found, clampView({ ...view, x: view.x + event.clientX - previous.x, y: view.y + event.clientY - previous.y }, fitted, maxScale(fitted.width, found.canvas.width)));
}

/**
 * Pointer released
 * @param event - The pointer
 */
function onPointerUp(event: PointerEvent): void {
    pointers.delete(event.pointerId);
    pinchSpan = span();
}

/**
 * Double-click zooms in on the point, or back to fitted when zoomed in already
 * @param dialog - The viewer
 * @param event - The click
 */
function onDoubleClick(dialog: HTMLElement, event: MouseEvent): void {
    const found = parts(dialog);
    if (!found || !onStage(event)) { return; }
    if (view.scale > 1) { apply(found, FITTED); return; }
    const fitted = fittedSize(found.frame);
    // To 4 screen pixels a map pixel at least, within the limit
    const wanted = Math.max(2, (4 * found.canvas.width) / Math.max(1, fitted.width));
    zoomBy(found, Math.min(wanted, maxScale(fitted.width, found.canvas.width)), { x: event.clientX, y: event.clientY });
}

/**
 * + zooms in, − out and 0 back to fitted
 * @param dialog - The viewer
 * @param event - The key
 * @returns True if the key was used
 */
export function zoomKey(dialog: HTMLElement, event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey) { return false; }
    const found = parts(dialog);
    if (!found) { return false; }
    if (event.key === '+' || event.key === '=') { zoomBy(found, ZOOM_STEP); return true; }
    if (event.key === '-' || event.key === '_') { zoomBy(found, 1 / ZOOM_STEP); return true; }
    if (event.key === '0') { apply(found, FITTED); return true; }
    return false;
}

/**
 * Show the picture fitted again (another photo, or the viewer opening)
 * @param dialog - The viewer
 */
export function resetZoom(dialog: HTMLElement): void {
    pointers.clear();
    const found = parts(dialog);
    view = FITTED;
    if (found) { apply(found, FITTED); }
}

/**
 * Listen on the viewer; once
 * @param dialog - The viewer
 */
export function listenForZoom(dialog: HTMLElement): void {
    dialog.addEventListener('wheel', (event) => { onWheel(dialog, event); }, { passive: false });
    dialog.addEventListener('pointerdown', (event) => { onPointerDown(dialog, event); });
    dialog.addEventListener('pointermove', (event) => { onPointerMove(dialog, event); });
    dialog.addEventListener('pointerup', onPointerUp);
    dialog.addEventListener('pointercancel', onPointerUp);
    dialog.addEventListener('dblclick', (event) => { onDoubleClick(dialog, event); });
    dialog.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('.map-art-viewer-zoom')) { resetZoom(dialog); }
    });
}
