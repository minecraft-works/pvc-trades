/**
 * Step definitions for personal bookmarks (bookmarks.feature): the Bookmarks
 * dialog (add, edit in place, link a portal, turn off), the Map view's
 * Bookmarks layer and the `bookmarks` collection synced between devices
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { DataTable } from 'playwright-bdd';

import { Given, Then, When } from './fixtures';

const DIALOG = '#bookmarks-dialog';
const ROW = `${DIALOG} .bookmark-row:not(.bookmark-inline-edit)`;
const EDIT_FORM = `${DIALOG} .bookmark-inline-edit`;
const MAP_PIN = '#map-container .bookmark-map-pin';
const STORAGE_KEY = 'shop-trades-bookmarks';
const WORLD_IDS: Readonly<Record<string, string>> = { Overworld: 'overworld', Nether: 'the_nether', End: 'the_end' };
const SEED_TIME = 1_700_000_000_000;

/** Where a tap on the map showed its coordinates, by page */
const tappedSpots = new WeakMap<Page, { readonly x: string; readonly z: string }>();

/**
 * A bookmark's row in the open Bookmarks dialog
 * @param page - Device
 * @param label - The bookmark's label
 * @returns Its row
 */
function row(page: Page, label: string): Locator {
    const escaped = label.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`);
    const exact = new RegExp(`^${escaped}$`, 'u');
    return page.locator(ROW).filter({ has: page.locator('.bookmark-row-label', { hasText: exact }) });
}

/**
 * Open the Bookmarks dialog, unless it is open
 * @param page - Device
 */
async function openBookmarks(page: Page): Promise<void> {
    if (!await page.locator(DIALOG).isVisible()) { await page.locator('#open-bookmarks').click(); }
    await expect(page.locator(DIALOG)).toBeVisible();
}

/**
 * Fill in the Bookmarks dialog's Add form
 * @param page - Device
 * @param label - Label
 * @param coords - X, Y and Z
 */
async function fillAddForm(page: Page, label: string, coords: readonly [number, number, number]): Promise<void> {
    const [x, y, z] = coords;
    await page.locator('#bookmark-label-input').fill(label);
    await page.locator('#bookmark-x-input').fill(String(x));
    await page.locator('#bookmark-y-input').fill(String(y));
    await page.locator('#bookmark-z-input').fill(String(z));
}

/**
 * Add a bookmark through the Bookmarks dialog
 * @param page - Device
 * @param label - Label
 * @param coords - X, Y and Z
 */
async function addBookmark(page: Page, label: string, coords: readonly [number, number, number]): Promise<void> {
    await openBookmarks(page);
    await fillAddForm(page, label, coords);
    await page.locator(`${DIALOG} .bookmark-submit-btn`).click();
}

/**
 * Expect the open Bookmarks dialog to list a bookmark at its coordinates
 * @param page - Device
 * @param label - Label
 * @param coords - "x, y, z"
 */
async function expectListed(page: Page, label: string, coords: string): Promise<void> {
    await expect(row(page, label)).toHaveCount(1);
    await expect(row(page, label).locator('.bookmark-coord-pair').first()).toHaveText(coords);
}

/**
 * Expect the open Bookmarks dialog to list nothing
 * @param page - Device
 */
async function expectNoBookmarks(page: Page): Promise<void> {
    await expect(page.locator(ROW)).toHaveCount(0);
    await expect(page.locator(`${DIALOG} .bookmarks-empty p`).first()).toHaveText('No bookmarks yet');
}

/**
 * Expect the Bookmarks button's count
 * @param page - Device
 * @param count - Bookmarks saved
 */
async function expectBadge(page: Page, count: number): Promise<void> {
    await expect(page.locator('#bookmarks-badge')).toHaveText(String(count));
    await (count === 0 ? expect(page.locator('#bookmarks-badge')).toBeHidden() : expect(page.locator('#bookmarks-badge')).toBeVisible());
}

/**
 * The labels of the bookmarks the map draws, read through the saved bookmarks
 * @param page - Device
 * @returns Labels, sorted
 */
async function drawnBookmarks(page: Page): Promise<string[]> {
    return page.evaluate(({ selector, key }) => {
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; label?: string }[];
        const labels = new Map(saved.map(item => [item.id, item.label ?? '']));
        return [...document.querySelectorAll<HTMLElement>(selector)].map(pin => labels.get(pin.dataset['bookmarkId'] ?? '') ?? '?').toSorted((a, b) => a.localeCompare(b));
    }, { selector: MAP_PIN, key: STORAGE_KEY });
}

/**
 * The id of the saved bookmark with a label
 * @param page - Device
 * @param label - Label
 * @returns Its id
 */
async function bookmarkId(page: Page, label: string): Promise<string> {
    const id = await page.evaluate(({ key, name }) => {
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; label?: string }[];
        return saved.find(item => item.label === name)?.id;
    }, { key: STORAGE_KEY, name: label });
    if (id === undefined) { throw new Error(`No saved bookmark "${label}"`); }
    return id;
}

/**
 * The middle of the map, in the window
 * @param page - Device
 * @returns Its point
 */
async function mapMiddle(page: Page): Promise<{ x: number; y: number }> {
    const box = await page.locator('#map-container').boundingBox();
    if (!box) { throw new Error('The map has no box'); }
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

/**
 * The page of a device
 * @param device - "laptop" or "phone"
 * @param page - The laptop
 * @param phone - The phone
 * @returns Its page
 */
function deviceOf(device: string, page: Page, phone: Page): Page {
    return device === 'phone' ? phone : page;
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('I have the bookmarks:', async ({ page }, table: DataTable) => {
    const items = table.hashes().map((bookmark, index) => {
        const world = WORLD_IDS[bookmark['world'] ?? ''];
        if (world === undefined) { throw new Error(`Unknown world "${bookmark['world'] ?? ''}"`); }
        const label = bookmark['label'] ?? '';
        return {
            world,
            label,
            id: `bm_${label.toLowerCase().replaceAll(/[^a-z0-9]/gu, '')}`,
            x: Number(bookmark['x']),
            y: Number(bookmark['y']),
            z: Number(bookmark['z']),
            color: '#44ddaa',
            // The list shows the newest first: the table's order
            addedAt: SEED_TIME - index * 1000,
        };
    });
    await page.addInitScript(({ key, saved }) => {
        if (localStorage.getItem(key) === null) { localStorage.setItem(key, saved); }
    }, { key: STORAGE_KEY, saved: JSON.stringify(items) });
});

// ============================================================================
// WHEN Steps: the Bookmarks dialog
// ============================================================================

When('I open the Bookmarks dialog', async ({ page }) => {
    await openBookmarks(page);
});

When('I open the Bookmarks dialog with the keyboard', async ({ page }) => {
    await page.locator('#open-bookmarks').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(DIALOG)).toBeVisible();
});

When('I close the Bookmarks dialog', async ({ page }) => {
    await page.locator('#close-bookmarks').click();
    await expect(page.locator(DIALOG)).toBeHidden();
});

When('I add the bookmark {string} at {int}, {int}, {int}', async ({ page }, label: string, x: number, y: number, z: number) => {
    await addBookmark(page, label, [x, y, z]);
});

When('I fill in the bookmark {string} at {int}, {int}, {int} and press Enter', async ({ page }, label: string, x: number, y: number, z: number) => {
    await fillAddForm(page, label, [x, y, z]);
    await page.locator('#bookmark-z-input').press('Enter');
});

When('I edit {string} to be called {string}', async ({ page }, label: string, renamed: string) => {
    await row(page, label).getByRole('button', { name: `Edit ${label}` }).click();
    await page.locator(`${EDIT_FORM} .bookmark-edit-label`).fill(renamed);
    await page.locator(`${EDIT_FORM} .bookmark-edit-save`).click();
});

When('I edit {string} to lie at {int}, {int}, {int}', async ({ page }, label: string, x: number, y: number, z: number) => {
    await row(page, label).getByRole('button', { name: `Edit ${label}` }).click();
    await page.locator(`${EDIT_FORM} .bookmark-edit-x`).fill(String(x));
    await page.locator(`${EDIT_FORM} .bookmark-edit-y`).fill(String(y));
    await page.locator(`${EDIT_FORM} .bookmark-edit-z`).fill(String(z));
    await page.locator(`${EDIT_FORM} .bookmark-edit-save`).click();
});

When('I cancel the edit', async ({ page }) => {
    await page.locator(`${EDIT_FORM} .bookmark-edit-cancel`).click();
    await expect(page.locator(EDIT_FORM)).toHaveCount(0);
});

When('I press Enter on the Edit button of {string}', async ({ page }, label: string) => {
    await row(page, label).getByRole('button', { name: `Edit ${label}` }).focus();
    await page.keyboard.press('Enter');
});

When('I type {string} as the label and press {string}', async ({ page }, text: string, key: string) => {
    const field = page.locator(`${EDIT_FORM} .bookmark-edit-label`);
    await expect(field).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(text);
    await expect(field).toHaveValue(text);
    await page.keyboard.press(key);
});

When('I link {string} with {string}', async ({ page }, source: string, target: string) => {
    await row(page, source).locator('.bookmark-link-btn').click();
    await row(page, target).getByRole('button', { name: `Link ${target} with ${source}` }).click();
});

When(/^I turn "([^"]+)" (on|off) in the Bookmarks dialog$/u, async ({ page }, label: string, state: string) => {
    const toggle = row(page, label).locator('.bookmark-enabled-toggle');
    await (state === 'on' ? toggle.check() : toggle.uncheck());
});

When('I show {string} on the map from the Bookmarks dialog', async ({ page }, label: string) => {
    await row(page, label).getByRole('button', { name: `Show ${label} on map` }).click();
    await expect(page.locator(DIALOG)).toBeHidden();
});

// ============================================================================
// WHEN Steps: the map
// ============================================================================

When('I tap the middle of the map', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => globalThis.__leafletMap !== undefined)).toBe(true);
    const { x, y } = await mapMiddle(page);
    await page.touchscreen.tap(x, y);
    // A tap on the ground shows its coordinates, as the pointer's hover does
    const coords = page.locator('#map-coords');
    await expect(coords).toHaveText(/^Overworld: -?\d+, -?\d+$/u);
    const match = /^Overworld: (-?\d+), (-?\d+)$/u.exec(await coords.textContent() ?? '');
    tappedSpots.set(page, { x: match?.[1] ?? '', z: match?.[2] ?? '' });
});

When('I long-press the middle of the map', async ({ page }) => {
    const { x, y } = await mapMiddle(page);
    const touch = { clientX: x, clientY: y, pointerType: 'touch', pointerId: 41, isPrimary: true, bubbles: true };
    const container = page.locator('#map-container');
    await container.dispatchEvent('pointerdown', touch);
    await expect(page.locator('.context-menu')).toBeVisible();
    await container.dispatchEvent('pointerup', touch);
});

When('I tap {string} in the map\'s menu', async ({ page }, label: string) => {
    await page.locator('.context-menu').getByRole('menuitem', { name: label, exact: true }).tap();
});

When('I type the label {string} and tap Add', async ({ page }, label: string) => {
    await page.locator('#bookmark-label-input').fill(label);
    await page.locator(`${DIALOG} .bookmark-submit-btn`).tap();
});

When('I click the bookmark {string} on the map', async ({ page }, label: string) => {
    const id = await bookmarkId(page, label);
    await page.locator(`${MAP_PIN}[data-bookmark-id="${id}"]`).click();
});

// ============================================================================
// WHEN Steps: sync
// ============================================================================

When(/^I add the bookmark "([^"]+)" at (-?\d+), (-?\d+), (-?\d+) on my (laptop|phone)$/u, async ({ page, phone }, label: string, x: string, y: string, z: string, device: string) => {
    await addBookmark(deviceOf(device, page, phone), label, [Number(x), Number(y), Number(z)]);
});

When(/^I delete the bookmark "([^"]+)" on my (laptop|phone)$/u, async ({ page, phone }, label: string, device: string) => {
    const target = deviceOf(device, page, phone);
    await openBookmarks(target);
    await row(target, label).getByRole('button', { name: `Delete ${label}` }).click();
    await expect(row(target, label)).toHaveCount(0);
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the Bookmarks dialog lists {string} at {string}', async ({ page }, label: string, coords: string) => {
    await expectListed(page, label, coords);
});

Then('the Bookmarks dialog lists only {string} at {string} and in the Nether at {string}', async ({ page }, label: string, coords: string, nether: string) => {
    await expect(page.locator(ROW)).toHaveCount(1);
    await expectListed(page, label, coords);
    await expect(row(page, label).locator('.bookmark-coord-pair').nth(1)).toHaveText(nether);
});

Then('the Bookmarks dialog lists no bookmarks', async ({ page }) => {
    await expectNoBookmarks(page);
});

Then('the Bookmarks button counts {int}', async ({ page }, count: number) => {
    await expectBadge(page, count);
});

Then('the bookmark form says {string}', async ({ page }, message: string) => {
    await expect(page.locator(`${DIALOG} .bookmark-form .bookmark-form-error`)).toHaveText(message);
});

Then('the bookmark form shows no error', async ({ page }) => {
    await expect(page.locator(`${DIALOG} .bookmark-form .bookmark-form-error`)).toHaveCount(0);
});

Then('the bookmark being edited says {string}', async ({ page }, message: string) => {
    await expect(page.locator(`${EDIT_FORM} .bookmark-form-error`)).toHaveText(message);
});

Then('{string} is listed as hidden from the map', async ({ page }, label: string) => {
    await expect(row(page, label)).toHaveClass(/\bbookmark-row--disabled\b/u);
    await expect(row(page, label).locator('.bookmark-enabled-toggle')).not.toBeChecked();
    await expect(row(page, label).locator('.bookmark-enabled-toggle')).toHaveAccessibleName(`Show ${label} on map and in-game`);
});

Then('the bookmark label field has the focus, empty for the next one', async ({ page }) => {
    await expect(page.locator('#bookmark-label-input')).toBeFocused();
    await expect(page.locator('#bookmark-label-input')).toHaveValue('');
    await expect(page.locator('#bookmark-x-input')).toHaveValue('');
    await expect(page.locator('#bookmark-z-input')).toHaveValue('');
});

Then('the label being edited has the focus and holds {string}', async ({ page }, label: string) => {
    await expect(page.locator(`${EDIT_FORM} .bookmark-edit-label`)).toBeFocused();
    await expect(page.locator(`${EDIT_FORM} .bookmark-edit-label`)).toHaveValue(label);
});

Then('the Edit button of {string} has the focus', async ({ page }, label: string) => {
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(row(page, label).getByRole('button', { name: `Edit ${label}` })).toBeFocused();
});

Then('the Bookmarks dialog is closed, its button focused', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
    await expect(page.locator('#open-bookmarks')).toBeFocused();
});

Then('the Bookmarks dialog is closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
});

Then('the Bookmarks dialog is open, the focus on {string}', async ({ page }, name: string) => {
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator(DIALOG).getByRole('button', { name, exact: true })).toBeFocused();
});

Then('the Bookmarks dialog shows only its add form, at the tapped spot, Y {int}', async ({ page }, y: number) => {
    const spot = tappedSpots.get(page);
    if (!spot) { throw new Error('No spot was tapped on the map'); }
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator('#bookmark-x-input')).toHaveValue(spot.x);
    await expect(page.locator('#bookmark-y-input')).toHaveValue(String(y));
    await expect(page.locator('#bookmark-z-input')).toHaveValue(spot.z);
    await expect(page.locator(`${DIALOG} .bookmarks-list, ${DIALOG} .bookmarks-empty`)).toHaveCount(0);
});

Then('the map shows the bookmarks {string}', async ({ page }, labels: string) => {
    await expect.poll(() => drawnBookmarks(page)).toEqual(labels.split(', ').toSorted((a, b) => a.localeCompare(b)));
});

Then('the map shows no bookmarks', async ({ page }) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator(MAP_PIN)).toHaveCount(0);
});

Then('the map shows {string} selected at {string}', async ({ page }, label: string, coords: string) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator('#map-container .bookmark-map-marker--selected')).toHaveCount(1);
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveText(`${label} · ${coords.replace(/^\w+: /u, '')}`);
    await expect(page.locator('#map-coords')).toHaveText(coords);
});

Then(/^my (laptop|phone) lists the bookmark "([^"]+)" at "([^"]+)"$/u, async ({ page, phone }, device: string, label: string, coords: string) => {
    const target = deviceOf(device, page, phone);
    await openBookmarks(target);
    await expectListed(target, label, coords);
});

Then(/^my (laptop|phone) lists no bookmarks$/u, async ({ page, phone }, device: string) => {
    const target = deviceOf(device, page, phone);
    await openBookmarks(target);
    await expectNoBookmarks(target);
});

Then(/^my (laptop|phone)'s Bookmarks button counts (\d+)$/u, async ({ page, phone }, device: string, count: string) => {
    await expectBadge(deviceOf(device, page, phone), Number(count));
});
