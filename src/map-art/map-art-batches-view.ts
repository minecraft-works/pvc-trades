/**
 * The Map Art view's photos, drawn a batch at a time: the first at once, the
 * next each time the end of what is drawn comes near the view. A gallery of
 * thousands of pictures shows at once instead of after building every card
 * (a phone froze for most of a second), and what is never scrolled to is
 * never built. The batch's end is an empty element the cards template puts
 * after the photos while more are to come (`.map-art-photos-more`).
 *
 * @module map-art/map-art-batches-view
 */

/** Photos drawn at once, and each time the end comes near: more than a screen of the smallest photos */
const BATCH = 120;

/** How far below the view the end of what is drawn starts the next batch */
const AHEAD = '0px 0px 1500px 0px';

/** The end of what is drawn */
const MORE = '.map-art-photos-more';

/** Watches the end of what is drawn; disconnected while the view is hidden */
let observer: IntersectionObserver | undefined;

/** Draws the next batch of the photos drawn last, until a new drawing starts */
let next: (() => void) | undefined;

/** Draws the photos drawn last again, as many as are drawn: their state changed (a pick) */
let again: (() => void) | undefined;

/** How many photos the last drawing shows: a drawing that keeps the place draws as many */
let drawn = 0;

/**
 * Draw photos a batch at a time, the next batch when the end of what is drawn
 * comes within {@link AHEAD} of the view. The same question drawn again (new
 * shop data) draws as many as were drawn at once, so the page keeps its
 * height and the player's place; a new one starts again with one batch
 * @param body - The view's body
 * @param total - How many photos there are
 * @param draw - Draws the first `count` photos, with the end element when `more` are to come
 * @param keep - Draw as many as the last drawing at once
 * @param minCount - Minimum photos to draw at once (e.g. to include a newly saved picture)
 */
export function drawInBatches(body: HTMLElement, total: number, draw: (count: number, more: boolean) => void, keep = false, minCount = 0): void {
    let count = 0;
    const show = (upTo: number): void => {
        count = Math.min(total, upTo);
        drawn = count;
        draw(count, count < total);
        watchEnd(body);
    };
    const batch = (): void => {
        if (next === batch && body.isConnected) { show(count + BATCH); }
    };
    next = batch;
    again = () => {
        if (next === batch && body.isConnected) { draw(count, count < total); }
    };
    show(Math.max(keep ? drawn : 0, BATCH, minCount));
}

/** Draw the photos drawn last again, as many as are drawn, for a change of their state */
export function redrawBatches(): void {
    again?.();
}

/** Stop drawing batches: the body shows no photos now */
export function stopBatches(): void {
    observer?.disconnect();
    next = undefined;
    again = undefined;
    drawn = 0;
}

/**
 * Watch the end of what is drawn, if more are to come
 * @param body - The view's body
 */
function watchEnd(body: HTMLElement): void {
    observer?.disconnect();
    const end = body.querySelector(MORE);
    if (!end) { return; }
    observer = new IntersectionObserver((entries) => {
        if (entries.some(entry => entry.isIntersecting)) { next?.(); }
    }, { rootMargin: AHEAD });
    observer.observe(end);
}

/** Stop drawing while the view is hidden */
export function pauseBatches(): void {
    observer?.disconnect();
}

/**
 * Go on drawing when the view shows again as it was left
 * @param body - The view's body
 */
export function resumeBatches(body: HTMLElement): void {
    watchEnd(body);
}
