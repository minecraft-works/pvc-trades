/**
 * Step definitions for drawing a gallery view again (ADR-064): the same
 * question asked again (new shop data) keeps what the Art and Collectables
 * views show, drawn, where the player was; a new question (another filter)
 * shows its answer from the top
 */
import { expect } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { refreshShopDataWith } from './helpers/dynamic-data';
import { mockMapArt, PLACE, plain, SUNSET } from './helpers/map-art';

/** A gallery view's element and its items, by its tab's label */
const GALLERIES: Readonly<Record<string, { readonly page: string; readonly item: string; readonly drawn: string }>> = {
    Art: { page: '#map-art-page', item: '.map-art-photo', drawn: 'canvas[data-shown]' },
    Collectables: { page: '#collectables-page', item: '.collectable', drawn: '.item-icon[data-drawn]' },
};

/**
 * A gallery view by its tab's label
 * @param view - The label
 * @returns Its selectors
 */
function gallery(view: string): { readonly page: string; readonly item: string; readonly drawn: string } {
    const found = GALLERIES[view];
    if (!found) { throw new Error(`No gallery view "${view}"`); }
    return found;
}

Given('players sent {int} pictures, {string} among them', async ({ page }, count: number, sold: string) => {
    const others = Array.from({ length: count - 1 }, (_unused, at) => ({ picture: plain(5 + at), name: `Picture ${String(at + 1)}` }));
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: sold, pictures: [SUNSET] }], [{ picture: SUNSET, name: sold }, ...others]);
});

/**
 * Whether an item in the window is drawn (runs in the page)
 * @param items - The gallery's items
 * @param selector - What an item drawn holds
 * @returns True when one in the window is
 */
function drawnInView(items: Element[], selector: string): boolean {
    return items.some((each) => {
        const { top, bottom } = each.getBoundingClientRect();
        return bottom > 0 && top < globalThis.innerHeight && each.querySelector(selector) !== null;
    });
}

When('I mark what the {word} view shows', async ({ page }, view: string) => {
    const { page: root, item, drawn } = gallery(view);
    // Drawn in view: what the player sees must not be drawn again
    await expect.poll(() => page.locator(`${root} ${item}`).evaluateAll(drawnInView, drawn)).toBe(true);
    await page.locator(`${root} ${item}`).evaluateAll((items) => {
        for (const each of items) { Object.assign(each, { __marked: true }); }
        Object.assign(globalThis, { __marked: items.length, __markedAt: globalThis.scrollY });
    });
    await page.locator(`${root} ${item}`).evaluateAll((items, selector) => {
        Object.assign(globalThis, { __markedDrawn: items.filter(each => each.querySelector(selector) !== null).length });
    }, drawn);
});

Then('the {word} view kept what it showed, drawn, at the same place', async ({ page }, view: string) => {
    const { page: root, item, drawn } = gallery(view);
    const kept = (): Promise<{ marked: number; drawn: number; at: number }> => page.locator(`${root} ${item}`).evaluateAll((items, selector) => {
        const marked = items.filter(each => (each as unknown as { __marked?: boolean }).__marked === true);
        return { marked: marked.length, drawn: marked.filter(each => each.querySelector(selector) !== null).length, at: globalThis.scrollY };
    }, drawn);
    const before = await page.evaluate(() => {
        const { __marked, __markedAt, __markedDrawn } = globalThis as unknown as { __marked: number; __markedAt: number; __markedDrawn: number };
        return { __marked, __markedAt, __markedDrawn };
    });
    const now = await kept();
    // The same elements, none drawn again (a picture painted, an item's textures in), the page where it was
    expect(now.marked).toBe(before.__marked);
    expect(now.drawn).toBeGreaterThanOrEqual(before.__markedDrawn);
    expect(now.at).toBe(before.__markedAt);
});

Then('the {word} view shows from its top', async ({ page }, view: string) => {
    await expect(page.locator(gallery(view).page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => globalThis.scrollY)).toBe(0);
});

/**
 * A trade of the map art shop: one item for 2 diamonds
 * @param type - The item's type
 * @param name - Its name
 * @returns The recipe
 */
function sale(type: string, name: string): unknown {
    return { resultItem: { type, name, amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 2 }, stock: 5 };
}

When('the shop no longer sells {string}, only {string} and the bundle {string}', async ({ page }, gone: string, kept: string, bundle: string) => {
    expect([kept, bundle], 'what the shop keeps').not.toContain(gone);
    await refreshShopDataWith(page, { data: [{
        shopName: 'Gallery', shopOwner: 'Ann', world: 'World',
        location: `${String(PLACE.x)}.0, ${String(PLACE.y)}.0, ${String(PLACE.z)}.0`,
        recipes: [sale('FILLED_MAP', kept), sale('BUNDLE', bundle)],
    }] });
});
