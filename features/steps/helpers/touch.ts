/**
 * A finger on a touch screen, through the DevTools protocol so that the
 * browser scrolls (or not) and fires pointer events as it would for a real
 * touch: Playwright's touchscreen only taps
 */
import type { Locator, Page } from '@playwright/test';

/** A point on the screen, in CSS pixels */
export interface Point {
    readonly x: number;
    readonly y: number;
}

/**
 * Move a finger from one point to another in ten steps of a frame each, then
 * hold it still a moment before lifting it: the swipe leaves no fling behind
 * that would take the next tap (the times are the events' own, nothing waits)
 * @param page - Page
 * @param from - Where the finger goes down
 * @param to - Where it lifts
 */
export async function swipe(page: Page, from: Point, to: Point): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const start = Date.now() / 1000;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from], timestamp: start });
    for (let step = 1; step <= 10; step++) {
        const at = { x: from.x + (to.x - from.x) * step / 10, y: from.y + (to.y - from.y) * step / 10 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at], timestamp: start + step * FRAME_S });
    }
    const still = start + 10 * FRAME_S + HOLD_S;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to], timestamp: still });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: still });
    await cdp.detach();
}

/** A frame, in seconds */
const FRAME_S = 0.016;

/** How long the finger rests before it lifts, in seconds */
const HOLD_S = 0.3;

/**
 * Swipe sideways across the middle of an element
 * @param page - Page
 * @param element - Element
 * @param distance - How far the finger moves to the right (negative: to the left)
 */
export async function swipeAcross(page: Page, element: Locator, distance: number): Promise<void> {
    const box = await element.boundingBox();
    if (!box) { throw new Error('Nothing to swipe across'); }
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await swipe(page, { x: x - distance / 2, y }, { x: x + distance / 2, y });
}
