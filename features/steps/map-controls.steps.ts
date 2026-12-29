/**
 * Step definitions for map players, fullscreen toggle, summary label removal,
 * hover/touch coordinates, and contextual right-click copy menus.
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { setupMultiPlayerApiMock } from '../../tests/helpers/player-mocks';
import { Given, Then, When } from './fixtures';
import { photo } from './helpers/map-art';
import { waitForAnimationFrames } from './helpers/page';
import { leaveSearchFields } from './helpers/search-fields';

const MENU = '.context-menu';
const FULLSCREEN_BUTTON = '#map-fullscreen';
const MAP_CONTAINER = '#map-container';
const MAP_COORDS = '#map-coords';
const MAP_TITLE = '#map-title';

/**
 * Wait until the Leaflet map instance is mounted inside `#map-dialog`
 * @param page - Playwright page
 */
async function waitForMap(page: Page): Promise<void> {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
}

/**
 * Read the browser clipboard text
 * @param page - Playwright page
 * @returns Clipboard text
 */
function readClipboard(page: Page): Promise<string> {
    return page.evaluate(() => navigator.clipboard.readText());
}

/**
 * Center coordinates of a locator in viewport pixels
 * @param locator - Element locator
 * @returns Center `{ x, y }`
 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
    const box = await locator.boundingBox();
    if (!box) { throw new Error('Element has no bounding box'); }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

Given(String.raw`there is a player {string} in the overworld at \({int}, {int}\) facing yaw {int}`, async ({ multiPlayerMock }, name: string, x: number, z: number, yaw: number) => {
    multiPlayerMock.addPlayer(name, x, z, 'World', yaw);
});

When('I open a trade row on the map with players online', async ({ page, multiPlayerMock }) => {
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    await leaveSearchFields(page);
    await page.locator('.trade-row').first().locator('.distance').click();
    await waitForMap(page);
    await waitForAnimationFrames(page);
});

When('I open {string} on the map with players online', async ({ page, multiPlayerMock }, name: string) => {
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    const card = page.locator('#collectables-page .collectable', { has: page.locator('.collectable-name', { hasText: new RegExp(`^${name}$`, 'u') }) }).first();
    await card.locator('.collectable-place-button').click();
    await waitForMap(page);
    await waitForAnimationFrames(page);
});

When('I open the art {string} on the map with players online', async ({ page, multiPlayerMock }, name: string) => {
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    await photo(page, name).locator('.map-art-photo-places').click();
    await waitForMap(page);
    await waitForAnimationFrames(page);
});

Then('the player label for {string} should be visible without hovering', async ({ page }, name: string) => {
    // Move mouse away so the player marker is not hovered
    await page.mouse.move(1, 1);
    const label = page.locator(`#map-dialog [data-player="${name}"] .player-name`).first();
    await expect(label).toBeVisible();
    await expect(label).toHaveText(name);
});

Then('the player {string} should show a look-at beam rotated to {int} degrees', async ({ page }, name: string, degrees: number) => {
    const marker = page.locator(`#map-container .leaflet-player-marker[data-player="${name}"]`);
    await expect(marker).toBeVisible();
    await expect(marker).not.toHaveClass(/leaflet-player-marker--no-heading/u);
    const beam = marker.locator('.player-beam');
    await expect(beam).toBeVisible();
    const heading = await marker.evaluate(element => getComputedStyle(element).getPropertyValue('--heading').trim());
    expect(Number.parseFloat(heading)).toBeCloseTo(degrees, 0);
});

When('I click the map fullscreen toggle', async ({ page }) => {
    await page.locator(FULLSCREEN_BUTTON).click();
});

When('I tap the map fullscreen toggle', async ({ page }) => {
    await page.locator(FULLSCREEN_BUTTON).tap();
});

Then('the map should fill the entire viewport', async ({ page }) => {
    const viewport = page.viewportSize();
    if (!viewport) { throw new Error('No viewport size'); }
    await expect.poll(async () => {
        const box = await page.locator(MAP_CONTAINER).boundingBox();
        if (!box) { return false; }
        return Math.abs(box.x) <= 1 && Math.abs(box.y) <= 1
            && Math.abs(box.width - viewport.width) <= 2
            && Math.abs(box.height - viewport.height) <= 2;
    }).toBe(true);
});

Then('the map should not fill the entire viewport', async ({ page }) => {
    const viewport = page.viewportSize();
    if (!viewport) { throw new Error('No viewport size'); }
    await expect.poll(async () => {
        const box = await page.locator(MAP_CONTAINER).boundingBox();
        if (!box) { return false; }
        return box.width < viewport.width - 4 || box.height < viewport.height - 4;
    }).toBe(true);
});

Then('the map fullscreen toggle should be pressed', async ({ page }) => {
    await expect(page.locator(FULLSCREEN_BUTTON)).toHaveAttribute('aria-pressed', 'true');
});

Then('the map fullscreen toggle should not be pressed', async ({ page }) => {
    await expect(page.locator(FULLSCREEN_BUTTON)).toHaveAttribute('aria-pressed', 'false');
});

Then('the map fullscreen toggle should be at least {int} pixels tall', async ({ page }, minHeight: number) => {
    await waitForMap(page);
    const box = await page.locator(FULLSCREEN_BUTTON).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(minHeight);
});

Then('the map summary title should be hidden', async ({ page }) => {
    await expect(page.locator(MAP_TITLE)).toBeHidden();
});

Then('the map bottom coords should be hidden', async ({ page }) => {
    await expect(page.locator(MAP_COORDS)).toBeHidden();
});

When('I hover over the center of the map', async ({ page }) => {
    const { x, y } = await centerOf(page.locator(MAP_CONTAINER));
    await page.mouse.move(x, y);
});

When('I move the mouse off the map', async ({ page }) => {
    await page.mouse.move(1, 1);
});

When('I tap the center of the map', async ({ page }) => {
    await waitForMap(page);
    const { x, y } = await centerOf(page.locator(MAP_CONTAINER));
    await page.touchscreen.tap(x, y);
});

Then('the map bottom coords should show coordinates for {string}', async ({ page }, worldName: string) => {
    const coords = page.locator(MAP_COORDS);
    await expect(coords).toBeVisible();
    await expect(coords).toHaveText(new RegExp(`^${worldName}: -?\\d+, -?\\d+$`, 'u'));
});

When('I right-click the center of the map', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const { x, y } = await centerOf(page.locator(MAP_CONTAINER));
    await page.mouse.click(x, y, { button: 'right' });
});

When('I right-click the shop {string} on the map', async ({ page }, name: string) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const dots = page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)');
    const count = await dots.count();
    for (let index = 0; index < count; index++) {
        const dot = dots.nth(index);
        await dot.hover();
        const tooltip = page.locator('.map-shop-tooltip');
        if (await tooltip.isVisible()) {
            const text = await tooltip.innerText();
            if (text.includes(name)) {
                await dot.click({ button: 'right' });
                return;
            }
        }
    }
    throw new Error(`Shop dot "${name}" not found on map`);
});

When('I right-click the placed {string} on the map', async ({ page }, name: string) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const tile = page.locator(`#map-dialog .placed-marker-picture[aria-label=${JSON.stringify(name)}]`).first();
    await expect(tile).toBeVisible();
    await tile.click({ button: 'right' });
});

When('I right-click the player {string} on the map', async ({ page }, name: string) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const marker = page.locator(`#map-container .leaflet-player-marker[data-player="${name}"]`);
    await expect(marker).toBeVisible();
    await waitForAnimationFrames(page);
    const { x, y } = await centerOf(marker);
    await page.mouse.click(x, y, { button: 'right' });
});

When('I right-click the selected shop on the map', async ({ page }) => {
    const pin = page.locator('#map-container .leaflet-pin-marker');
    await expect(pin).toHaveCSS('opacity', '1');
    const { x, y } = await centerOf(pin);
    await page.mouse.click(x, y, { button: 'right' });
});

Then('the context menu should show the shop {string} by {string}', async ({ page }, shop: string, owner: string) => {
    const menu = page.locator(MENU);
    await expect(menu.locator('.map-shop-name')).toHaveText(shop);
    await expect(menu.locator('.map-shop-owner')).toHaveText(`by ${owner}`);
});

When('I tap the first shop dot on the map', async ({ page }) => {
    const dot = page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)').first();
    await expect(dot).toBeVisible();
    await dot.tap();
});

Then('the selected item\'s tooltip should stay visible on the map', async ({ page }) => {
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toBeVisible();
});

Then('the selected item\'s tooltip should be hidden', async ({ page }) => {
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(0);
});

When('I long-press slightly off the selected shop on the map', async ({ page }) => {
    const pin = page.locator('#map-container .leaflet-pin-marker');
    await expect(pin).toHaveCSS('opacity', '1');
    // Wait for panTo to settle so the offset is measured relative to the resting pin position
    let previous: { x: number; y: number } | undefined;
    let settled = { x: 0, y: 0 };
    await expect.poll(async () => {
        const current = await centerOf(pin);
        const same = previous !== undefined && Math.abs(current.x - previous.x) < 1 && Math.abs(current.y - previous.y) < 1;
        previous = current;
        if (same) { settled = current; }
        return same;
    }).toBe(true);
    // 22px offset from the selected pin centre — still within the forgiving hit radius
    const offX = settled.x + 22;
    const offY = settled.y + 12;
    const container = page.locator(MAP_CONTAINER);
    const touch = { clientX: offX, clientY: offY, pointerType: 'touch', pointerId: 19, isPrimary: true, bubbles: true };
    await container.dispatchEvent('pointerdown', touch);
    await expect(page.locator(MENU)).toBeVisible();
    await container.dispatchEvent('pointerup', touch);
});

When('I long-press the first shop dot on the map', async ({ page }) => {
    const dot = page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)').first();
    await expect(dot).toBeVisible();
    const { x, y } = await centerOf(dot);
    const touch = { clientX: x, clientY: y, pointerType: 'touch', pointerId: 11, isPrimary: true, bubbles: true };
    await dot.dispatchEvent('pointerdown', touch);
    await expect(page.locator(MENU)).toBeVisible();
    await dot.dispatchEvent('pointerup', touch);
});

Then('the context menu should show a preview of the art {string}', async ({ page }, title: string) => {
    const menu = page.locator(MENU);
    await expect(menu.locator('.map-context-art-preview canvas')).toBeVisible();
    await expect(menu.locator('.map-shop-name')).toHaveText(title);
});

Then('the context menu should offer {string}', async ({ page }, label: string) => {
    await expect(page.locator(MENU).getByRole('menuitem', { name: label, exact: true })).toBeVisible();
});

When('I choose {string} from the map context menu', async ({ page }, label: string) => {
    await page.locator(MENU).getByRole('menuitem', { name: label, exact: true }).click();
});

Then('the clipboard should hold 2D map coordinates', async ({ page }) => {
    await expect.poll(() => readClipboard(page)).toMatch(/^-?\d+ -?\d+$/u);
});

Then('the clipboard should hold 3D coordinates', async ({ page }) => {
    await expect.poll(() => readClipboard(page)).toMatch(/^-?\d+ -?\d+ -?\d+$/u);
});

Then('the clipboard should contain {string}', async ({ page }, text: string) => {
    await expect.poll(() => readClipboard(page)).toContain(text);
});

Then('the copy dialog should show 2D map coordinates, selected', async ({ page }) => {
    const field = page.locator('#copy-dialog .copy-dialog-text');
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await expect.poll(() => field.inputValue()).toMatch(/^-?\d+ -?\d+$/u);
    await expect.poll(() => field.evaluate((element: HTMLTextAreaElement) =>
        element.selectionStart === 0 && element.selectionEnd === element.value.length)).toBe(true);
});

When('I multi-touch hold the center of the map', async ({ page }) => {
    const container = page.locator(MAP_CONTAINER);
    await expect(container).toBeVisible();
    const box = await container.boundingBox();
    if (!box) { throw new Error('Map container has no bounding box'); }
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.locator(MAP_CONTAINER).evaluate((element, { x, y }) => {
        element.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: x - 20, clientY: y,
        }));
        element.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId: 2, pointerType: 'touch', clientX: x + 20, clientY: y,
        }));
    }, { x: cx, y: cy });
    await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 650); }));
    await page.locator(MAP_CONTAINER).evaluate((element, { x, y }) => {
        element.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true, cancelable: true, pointerId: 2, pointerType: 'touch', clientX: x + 20, clientY: y,
        }));
        element.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: x - 20, clientY: y,
        }));
    }, { x: cx, y: cy });
});

When('I choose {string} for the map view mode', async ({ page }, mode: string) => {
    const toggle = page.locator('#map-layers .map-layers-toggle');
    if (await toggle.getAttribute('aria-expanded') !== 'true') { await toggle.click(); }
    const panel = page.locator('#map-layers-panel');
    await expect(panel).toBeVisible();
    await panel.locator('[role="radiogroup"][aria-label="Map view mode"] [role="radio"]', { hasText: new RegExp(`^${mode}$`, 'u') }).click();
});

Then('the map view mode should be {string}', async ({ page }, mode: string) => {
    const option = page.locator('#map-layers-panel [role="radiogroup"][aria-label="Map view mode"] [role="radio"]', { hasText: new RegExp(`^${mode}$`, 'u') });
    await expect(option).toHaveAttribute('aria-checked', 'true');
});
