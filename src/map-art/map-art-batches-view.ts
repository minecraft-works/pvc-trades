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

/**
 * Draw photos a batch at a time, the next batch when the end of what is drawn comes within {@link AHEAD} of the view
 * @param body - The view's body
 * @param total - How many photos there are
 * @param draw - Draws the first `count` photos, with the end element when `more` are to come
 */
export function drawInBatches(body: HTMLElement, total: number, draw: (count: number, more: boolean) => void): void {
    let count = 0;
    const batch = (): void => {
        if (next !== batch || !body.isConnected) { return; }
        count = Math.min(total, count + BATCH);
        draw(count, count < total);
        watchEnd(body);
    };
    next = batch;
    batch();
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
