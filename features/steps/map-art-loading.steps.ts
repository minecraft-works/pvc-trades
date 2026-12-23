/**
 * Step definitions for the Art view loading a little at a time: placeholder
 * photos while its list of pictures loads, the photos a batch at a time, and
 * each picture as it arrives (map-art-batches-view.ts)
 */
import { deflateRawSync } from 'node:zlib';

import { expect, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { mockMapArt, PAGE } from './helpers/map-art';

/** What a test holds back until it lets it through, by what: the list of pictures, the pictures */
const releases = new WeakMap<Page, Map<'list' | 'pictures', () => void>>();

/** The list of pictures, without a picture's own address */
const LIST = /pvc-history\.minecraft-works\.workers\.dev\/map-art$/u;
/** A picture's address */
const PICTURE = /pvc-history\.minecraft-works\.workers\.dev\/map-art\/[0-9a-f]{64}$/u;

/**
 * A picture of its own: water with a band of colour, its length and colour
 * telling it apart from every other by at least 200 pixels (more than near
 * copies differ by, ADR-049 section 17), and two pixels that number it
 * @param number - Which picture
 * @returns Raw deflate of its indices
 */
function numbered(number: number): Buffer {
    const indices = new Uint8Array(16_384).fill(4 * 12 + 2);
    indices.fill(4 * (1 + Math.floor(number / 60)) + 2, 0, 200 * (1 + (number % 60)));
    indices[0] = 4 * (1 + (number % 50)) + 2;
    indices[1] = 4 * (1 + Math.floor(number / 50)) + 2;
    return deflateRawSync(indices);
}

/**
 * Pictures players sent, newest first
 * @param page - Page
 * @param count - How many
 * @param gone - How many of the last are gone from the Worker
 */
async function sendPictures(page: Page, count: number, gone = 0): Promise<void> {
    const gallery = Array.from({ length: count }, (_unused, index) => ({ picture: numbered(index), name: `Picture ${String(index + 1)}` }));
    await mockMapArt(page, [], gallery, [], { missing: gallery.slice(count - gone).map(entry => entry.picture) });
}

/**
 * Hold the list of pictures and the pictures back until the test lets them through (a route added later wins)
 * @param page - Page
 */
async function holdMapArt(page: Page): Promise<void> {
    const held = new Map<'list' | 'pictures', () => void>();
    releases.set(page, held);
    const list = new Promise<void>((resolve) => { held.set('list', resolve); });
    const pictures = new Promise<void>((resolve) => { held.set('pictures', resolve); });
    await page.route(LIST, async (route) => {
        await list;
        await route.fallback();
    });
    await page.route(PICTURE, async (route) => {
        await pictures;
        await route.fallback();
    });
}

Given('players sent {int} pictures, one of them gone, and the map art is slow to arrive', async ({ page }, count: number) => {
    await sendPictures(page, count, 1);
    await holdMapArt(page);
});

Given('players sent {int} pictures, and the map art is slow to arrive', async ({ page }, count: number) => {
    await sendPictures(page, count);
    await holdMapArt(page);
});

Given('players sent {int} pictures', async ({ page }, count: number) => {
    await sendPictures(page, count);
});

When('the list of pictures arrives', ({ page }) => {
    releases.get(page)?.get('list')?.();
});

When('the pictures arrive', ({ page }) => {
    releases.get(page)?.get('pictures')?.();
});

Then('the page shows placeholder photos while it loads', async ({ page }) => {
    const loading = page.locator(`${PAGE} .map-art-loading`);
    await expect(loading).toHaveAttribute('role', 'status');
    await expect(loading).toHaveAttribute('aria-busy', 'true');
    await expect(loading).toHaveText(/Loading map art/u);
    expect(await page.locator(`${PAGE} .map-art-placeholder`).count()).toBeGreaterThan(10);
    await expect(page.locator(`${PAGE} .map-art-photo-open`)).toHaveCount(0);
});

Then('the page shows {int} photos, each a placeholder until its picture arrives', async ({ page }, count: number) => {
    await expect(page.locator(`${PAGE} .map-art-photo-open`)).toHaveCount(count);
    await expect(page.locator(`${PAGE} .map-art-placeholder`)).toHaveCount(0);
    // Asked for, not in yet: each canvas waits, its button shows the placeholder
    await expect(page.locator(`${PAGE} canvas.map-art-thumb[data-painted]`)).toHaveCount(count);
    await expect(page.locator(`${PAGE} canvas.map-art-thumb[data-shown]`)).toHaveCount(0);
    const waiting = await page.locator(`${PAGE} .map-art-photo-open`).first().evaluate(element => getComputedStyle(element, '::after').content);
    expect(waiting).not.toBe('none');
});

Then('the {int} pictures that came show, and the gone one stops waiting', async ({ page }, shown: number) => {
    await expect(page.locator(`${PAGE} canvas.map-art-thumb[data-shown]`)).toHaveCount(shown + 1);
    await expect(page.locator(`${PAGE} canvas.map-art-thumb.map-art-failed`)).toHaveCount(1);
    const after = await page.locator(`${PAGE} .map-art-photo-open`).evaluateAll(elements => elements.map(element => getComputedStyle(element, '::after').content));
    expect(after).toEqual(after.map(() => 'none'));
});

Then('the page has drawn {int} photos', async ({ page }, count: number) => {
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveCount(count);
});

When('I scroll to the end of the photos', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-photo`).first()).toBeVisible();
    await page.evaluate(() => { globalThis.scrollTo(0, document.documentElement.scrollHeight); });
});

When('I move the focus to the last photo drawn', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveCount(120);
    await page.locator(`${PAGE} .map-art-photo-open`).last().focus();
});

When('I press Tab', async ({ page }) => {
    await page.keyboard.press('Tab');
});

Then('the focus is on a photo', async ({ page }) => {
    expect(await page.evaluate(() => document.activeElement?.closest('.map-art-photo') !== null)).toBe(true);
});

Then('the placeholder photos fill the width of the page', async ({ page }) => {
    const body = await page.locator(`${PAGE} .map-art-loading .map-art-photos`).boundingBox();
    const rows = await page.locator(`${PAGE} .map-art-placeholder`).evaluateAll(elements => {
        const right = new Map<number, number>();
        for (const element of elements) {
            const box = element.getBoundingClientRect();
            right.set(Math.round(box.top), Math.max(right.get(Math.round(box.top)) ?? 0, box.right));
        }
        return [...right.values()];
    });
    // Every full row but the last reaches the right edge, as the justified photos do
    for (const right of rows.slice(0, -1)) {
        expect(Math.abs(right - ((body?.x ?? 0) + (body?.width ?? 0)))).toBeLessThanOrEqual(6);
    }
    expect(rows.length).toBeGreaterThan(2);
});
