/**
 * Step definitions for tapping the results map: its shop dots, a "+N" dot,
 * and its ground. Real taps, so Leaflet sees what a phone sends.
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { Then, When } from './fixtures';

/** A shop's dot that shows: not hidden behind a better deal */
const SHOWN_DOT = '#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)';

/** The shop whose dot each page tapped last */
const tapped = new WeakMap<Page, string>();

/**
 * The name of the shop a dot belongs to, from its tooltip
 * @param dot - The dot
 * @returns Its shop's name
 */
async function shopOfDot(dot: Locator): Promise<string> {
    return dot.evaluate((element) => {
        interface Dot { getElement?: () => Element | undefined; getTooltip?: () => { getContent: () => unknown } | undefined }
        const map = (globalThis as unknown as { __leafletMap: { eachLayer: (callback: (layer: Dot) => void) => void } }).__leafletMap;
        let name = '';
        map.eachLayer((layer) => {
            if (layer.getElement?.() !== element) { return; }
            // The tooltip content is a function that renders the label element on demand
            const content = layer.getTooltip?.()?.getContent();
            const label: unknown = typeof content === 'function' ? content(layer) : content;
            name = label instanceof HTMLElement ? label.querySelector('strong')?.textContent ?? '' : '';
        });
        return name;
    });
}

/**
 * Wait until the map holds still: it may still be panning to the shop picked before, or to show a popup
 * @param page
 */
async function waitForStillMap(page: Page): Promise<void> {
    let last = '';
    await expect.poll(async () => {
        const now = await page.evaluate(() => {
            const map = (globalThis as unknown as { __leafletMap: { getCenter: () => unknown; getZoom: () => number } }).__leafletMap;
            return JSON.stringify([map.getCenter(), map.getZoom()]);
        });
        const still = now === last;
        last = now;
        return still;
    }, { intervals: [50] }).toBe(true);
}

/**
 * Tap the middle of a dot
 * @param page
 * @param dot - The dot
 */
async function tapDot(page: Page, dot: Locator): Promise<void> {
    await expect(dot).toHaveCount(1);
    tapped.set(page, await shopOfDot(dot));
    await waitForStillMap(page);
    const box = await dot.boundingBox();
    if (!box) { throw new Error('The dot is not on screen'); }
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

When('I tap the dot for {int} shops', async ({ page }, count: number) => {
    await tapDot(page, page.locator(`#map-container .shop-dot-marker[data-behind="${String(count - 1)}"]:not(.shop-dot-marker--hidden)`));
});

When('I tap the shop {string} on the map', async ({ page }, name: string) => {
    const dots = page.locator(SHOWN_DOT);
    const all = await dots.all();
    const names = await Promise.all(all.map(dot => shopOfDot(dot)));
    const index = names.indexOf(name);
    expect(index, `${name} has a dot that shows`).toBeGreaterThanOrEqual(0);
    await tapDot(page, dots.nth(index));
});

When('I tap the map where no shop is', async ({ page }) => {
    await waitForStillMap(page);
    // A spot of the map itself, well away from every marker and not under the card or the footer
    const spot = await page.evaluate(() => {
        const map = document.querySelector('#map-container')?.getBoundingClientRect();
        const centres = [...document.querySelectorAll('#map-container .leaflet-marker-icon')].map((marker) => {
            const box = marker.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        });
        let found: { x: number; y: number } | undefined;
        for (let y = (map?.top ?? 0) + 10; y < (map?.bottom ?? 0) - 10 && !found; y += 10) {
            for (let x = (map?.left ?? 0) + 10; x < (map?.right ?? 0) - 10 && !found; x += 10) {
                let clear = true;
                for (const centre of centres) { clear &&= Math.hypot(centre.x - x, centre.y - y) > 40; }
                const hit = document.elementFromPoint(x, y);
                if (clear && hit?.closest('#map-container') && !hit.closest('.leaflet-marker-icon, .leaflet-popup')) { found = { x, y }; }
            }
        }
        return found;
    });
    if (!spot) { throw new Error('No bare ground on the map'); }
    await page.touchscreen.tap(spot.x, spot.y);
});

Then('the map shows the shop whose dot I tapped', async ({ page }) => {
    const name = tapped.get(page);
    expect(name, 'a dot was tapped').toBeTruthy();
    const tooltip = page.locator('#map-container .map-shop-tooltip--selected');
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('strong')).toHaveText(name ?? '');
});
