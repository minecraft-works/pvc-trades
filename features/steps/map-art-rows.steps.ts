/**
 * Step definitions for map art on the trade rows (ADR-049): the map art shop,
 * the pictures players sent of its items, and the rows' picture icons
 */
import { expect, type Locator } from '@playwright/test';

import { mockShopData, openApp } from '../../tests/helpers/app';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';
import { HISTORY_URL, mockMapArt, PLACE, plain, row, SKY, SUNSET, VIEWER } from './helpers/map-art';
import { failUntilBack } from './helpers/outage';

/**
 * A trade of the map art shop: one item for 2 diamonds
 * @param type - The item's type
 * @param name - Its name
 * @returns The recipe
 */
function sale(type: string, name: string): unknown {
    return { resultItem: { type, name, amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 2 }, stock: 5 };
}

Given('a map art shop sells {string}, {string} and the bundle {string}', async ({ page }, first: string, second: string, bundle: string) => {
    await mockShopData(page, { data: [{
        shopName: 'Gallery',
        shopOwner: 'Ann',
        location: `${String(PLACE.x)}.0, ${String(PLACE.y)}.0, ${String(PLACE.z)}.0`,
        world: 'World',
        recipes: [sale('FILLED_MAP', first), sale('FILLED_MAP', second), sale('BUNDLE', bundle)],
    }] });
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
});

Given('a player sent the picture of {string} from the game', async ({ page }, name: string) => {
    await mockMapArt(page, [{ type: 'FILLED_MAP', name, pictures: [SUNSET] }]);
});

Given('a player sent the picture of {string}, but the history Worker lost it', async ({ page }, name: string) => {
    await mockMapArt(page, [{ type: 'FILLED_MAP', name, pictures: [SUNSET] }], [], [], { missing: [SUNSET] });
});

Given('a player sent the first and last of the {int} maps of the bundle {string}', async ({ page }, parts: number, name: string) => {
    const pictures = Array.from({ length: parts }, (_unused, part) => (part === 0 || part === parts - 1 ? plain(4 * (part + 2) + 1) : null));
    await mockMapArt(page, [{ type: 'BUNDLE', name, pictures }]);
});

Given('a player sent the picture of {string} and saw the bundle {string} with {int} maps in its trade window', async ({ page }, name: string, bundle: string, maps: number) => {
    await mockMapArt(page, [
        { type: 'FILLED_MAP', name, pictures: [SUNSET] },
        { type: 'BUNDLE', name: bundle, pictures: Array.from({ length: maps }, () => null) },
    ]);
});

Given('players saw {string} side by side on a wall next to the shop', async ({ page }, name: string) => {
    await mockMapArt(page, [], [], [{ name, seen: { ...PLACE, x: PLACE.x + 3 }, width: 2, height: 1, cells: [{ picture: SUNSET, rotation: 0 }, { picture: plain(29 * 4 + 1), rotation: 0 }] }]);
});

Given('a player sent {string} and players saw {string} side by side on a wall {int} blocks from the shop', async ({ page }, sent: string, name: string, blocks: number) => {
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: sent, pictures: [SUNSET] }], [], [
        { name, seen: { ...PLACE, x: PLACE.x + blocks }, width: 2, height: 1, cells: [{ picture: SUNSET, rotation: 0 }, { picture: plain(29 * 4 + 1), rotation: 0 }] },
    ]);
});

Given('the history Worker cannot serve the map art', async ({ page }) => {
    await page.route(/pvc-history\.minecraft-works\.workers\.dev\/map-art/u, route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } }));
});

Given('the history Worker cannot serve the map art index until the connection is back', async ({ page }) => {
    await failUntilBack(page, /pvc-history\.minecraft-works\.workers\.dev\/map-art$/u, route => route.abort('internetdisconnected'));
});

When('I press Try again on the Map Art page', async ({ page }) => {
    await page.locator('#map-art-page .map-art-retry').click();
});

Given('the app is open', async ({ page }) => {
    await openApp(page);
});

When('I open the picture of {string} from its row', async ({ page }, name: string) => {
    // The icon comes once the history updates have loaded the map art index
    const button = row(page, name).locator('.map-art-icon');
    await expect(button).toBeEnabled();
    await button.click();
    await expect(page.locator(VIEWER)).toBeVisible();
});

When('I tap the picture icon of {string}', async ({ page }, name: string) => {
    const button = row(page, name).locator('.map-art-icon');
    await expect(button).toBeEnabled();
    await button.tap();
    await expect(page.locator(VIEWER)).toBeVisible();
});

When('I try to open the picture of {string} from its row', async ({ page }, name: string) => {
    const button = row(page, name).locator('.map-art-icon');
    await expect(button).toBeEnabled();
    await button.click();
});

Then('the picture is drawn in the game\'s colours', async ({ page }) => {
    const canvas = page.locator(`${VIEWER} canvas.map-art-viewer-picture`);
    await expect(canvas).toHaveAccessibleName('Sunset');
    // Drawn once the picture has loaded: the top left is sky
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => [...(element.getContext('2d')?.getImageData(0, 0, 1, 1).data ?? [])])).toEqual(SKY);
});

Then('the viewer goes through {int} pictures', async ({ page }, count: number) => {
    const shown = (): Promise<string | null> => page.locator(`${VIEWER} canvas.map-art-viewer-picture`).getAttribute('data-hash');
    const first = await shown();
    const seen = new Set([first]);
    for (let step = 1; step < count; step++) {
        await page.keyboard.press('ArrowRight');
        await expect.poll(shown).not.toBe(first);
        seen.add(await shown());
    }
    expect(seen.size).toBe(count);
    // and round again to the first
    await page.keyboard.press('ArrowRight');
    await expect.poll(shown).toBe(first);
});

Then('the row of {string} has a picture icon', async ({ page }, name: string) => {
    await expect(row(page, name).locator('.map-art-icon')).toBeEnabled();
});

Then('the row of {string} has a greyed picture icon', async ({ page }, name: string) => {
    // The map art index has loaded once the row of the sent picture has its icon
    await expect(row(page, 'Sunset').locator('.map-art-icon')).toBeEnabled();
    await expect(row(page, name).locator('.map-art-icon')).toBeDisabled();
});

Then('the row of {string} has no picture icon', async ({ page }, name: string) => {
    await expect(row(page, name)).toBeVisible();
    await expect(row(page, name).locator('.map-art-icon')).toHaveCount(0);
});

Then('no row has a picture icon', async ({ page }) => {
    // The Map Art tab comes on with the history updates, before the index is asked for
    await expect(page.locator('#view-tab-map-art')).toBeEnabled();
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator('.trade-row .map-art-icon')).toHaveCount(0);
});

Then('the viewer says its picture could not be loaded', async ({ page }) => {
    await expect(page.locator(`${VIEWER} canvas.map-art-viewer-picture`)).toHaveClass(/\bmap-art-failed\b/u);
});

/** Most Tab presses through a row's buttons before giving up */
const ROW_TABS = 12;

/**
 * Whether the focus is on a row's picture icon, and whether it is still in the row
 * @param target - The row
 * @returns Where the focus is
 */
function focusIn(target: Locator): Promise<{ readonly icon: boolean; readonly inRow: boolean }> {
    return target.evaluate((element: Element) => ({
        icon: document.activeElement?.classList.contains('map-art-icon') ?? false,
        inRow: element.contains(document.activeElement),
    }));
}

When('I tab from the row of {string} to its picture icon', async ({ page }, name: string) => {
    const target = row(page, name);
    await expect(target.locator('.map-art-icon')).toBeEnabled();
    await target.focus();
    for (let presses = 0; presses < ROW_TABS; presses++) {
        const where = await focusIn(target);
        if (where.icon) { break; }
        await page.keyboard.press('Tab');
    }
    await expect(target.locator('.map-art-icon')).toBeFocused();
});

Then('the picture icon of {string} has the focus', async ({ page }, name: string) => {
    await expect(row(page, name).locator('.map-art-icon')).toBeFocused();
});

Then('the picture icon of {string} is named {string}', async ({ page }, name: string, label: string) => {
    const button = row(page, name).locator('.map-art-icon');
    await expect(button).toHaveAccessibleName(label);
    await expect(button).toHaveAttribute('title', label);
});

Then('Tab goes through the row of {string} without stopping on its picture icon', async ({ page }, name: string) => {
    const target = row(page, name);
    await target.focus();
    let stops = 0;
    for (let presses = 0; presses < ROW_TABS; presses++) {
        await page.keyboard.press('Tab');
        const where = await focusIn(target);
        expect(where.icon, 'the greyed icon took the focus').toBe(false);
        if (!where.inRow) { break; }
        stops++;
    }
    // It went through the row's other buttons (the star, + Cart) and out of it
    expect(stops).toBeGreaterThan(0);
    expect(stops).toBeLessThan(ROW_TABS);
});
