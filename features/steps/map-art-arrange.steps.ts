/**
 * Step definitions for arranging map art by hand (ADR-049): a trusted player
 * drags maps into one larger picture on the Map Art page, saved through the
 * sync Worker
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { SYNC_ROUTE_PATTERN, SYNC_SOCKET_ROUTE_PATTERN, SYNC_URL } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const PAGE = '#map-art-page';
const ARRANGE = '#map-art-arrange-dialog';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, DELETE' };

/** What the sync Worker was sent: the saved pieces' bodies and the removed keys */
interface SyncRequests {
    readonly saved: unknown[];
    readonly removed: string[];
    /** Maps moved between groups made by hand */
    readonly grouped: { readonly maps: readonly string[]; readonly to?: string }[];
}

const requests = new WeakMap<Page, SyncRequests>();

/**
 * The map last dropped on the grid, by page: the next drop goes beside it
 */
const lastDrop = new WeakMap<Page, number>();

/**
 * A photo of the Map Art page, by its picture's name
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
function card(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-photo`).filter({ has: page.locator(`.map-art-photo-open[aria-label="${name}"]`) });
}

/**
 * Drag with the mouse in small steps, as a hand does
 * @param page - Page
 * @param from - What to pick up
 * @param to - Where to drop it
 */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
    const start = await from.boundingBox();
    const end = await to.boundingBox();
    if (!start || !end) { throw new Error('Nothing to drag, or nowhere to drop it'); }
    await page.mouse.move(start.x + (start.width / 2), start.y + (start.height / 2));
    await page.mouse.down();
    await page.mouse.move(end.x + (end.width / 2), end.y + (end.height / 2), { steps: 8 });
    await page.mouse.up();
}

Given('this browser is paired with a trusted account', async ({ page }) => {
    await mockConfigRoute(page, { historyUrl: HISTORY_URL, syncUrl: SYNC_URL });
    await page.addInitScript(() => { localStorage.setItem('shop-trades-sync-device', JSON.stringify({ token: 'trusted-token', deviceId: 'browser' })); });
    const seen: SyncRequests = { saved: [], removed: [], grouped: [] };
    requests.set(page, seen);
    await page.routeWebSocket(SYNC_SOCKET_ROUTE_PATTERN, (socket) => { void socket.close(); });
    await page.route(SYNC_ROUTE_PATTERN, async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && path === '/map-art/piece') { seen.saved.push(request.postDataJSON()); }
        if (request.method() === 'DELETE' && path.startsWith('/map-art/piece/')) { seen.removed.push(path.slice('/map-art/piece/'.length)); }
        if (request.method() === 'POST' && path === '/map-art/groups') { seen.grouped.push(request.postDataJSON() as SyncRequests['grouped'][number]); }
        const known = request.method() === 'OPTIONS' || path.startsWith('/map-art/piece') || path.startsWith('/map-art/groups');
        await route.fulfill({ status: known ? 204 : 503, headers: CORS_HEADERS });
    });
});

When('I pick {string} and {string} to arrange', async ({ page }, first: string, second: string) => {
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await card(page, first).locator('.map-art-card-select').click();
    await card(page, second).locator('.map-art-card-select').click();
    await expect(page.locator(`${PAGE} .map-art-arrange-count`)).toHaveText('2 maps picked');
    await page.locator(`${PAGE} .map-art-arrange-go`).click();
    await expect(page.locator(ARRANGE)).toBeVisible();
});

When('I drag the first map onto the middle of the grid', async ({ page }) => {
    // An empty grid of 3 × 3 to start: the middle is square 4
    await drag(page, page.locator(`${ARRANGE} .map-art-arrange-map`).first(), page.locator(`${ARRANGE} .map-art-arrange-cell`).nth(4));
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(1);
    // With its free ring around it, the map is in the middle of a 3 × 3 grid again
    lastDrop.set(page, 4);
});

When('I drag the next map onto the bin', async ({ page }) => {
    await drag(page, page.locator(`${ARRANGE} .map-art-arrange-map`).first(), page.locator(`${ARRANGE} .map-art-arrange-bin`));
});

Then('the picture needs another map', async ({ page }) => {
    await expect(page.locator(`${ARRANGE} .map-art-arrange-map`)).toHaveCount(0);
    await expect(page.locator(`${ARRANGE} .dialog-summary-total`)).toHaveText('Place 2 maps or more');
    await expect(page.locator(`${ARRANGE} .map-art-arrange-save`)).toBeDisabled();
});

When('I cancel and arrange the picked maps again', async ({ page }) => {
    await page.locator(ARRANGE).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator(ARRANGE)).toBeHidden();
    await page.locator(`${PAGE} .map-art-arrange-go`).click();
    await expect(page.locator(`${ARRANGE} .map-art-arrange-map`)).toHaveCount(2);
});

When('I drag the next map to the right of it', async ({ page }) => {
    const right = (lastDrop.get(page) ?? 0) + 1;
    await drag(page, page.locator(`${ARRANGE} .map-art-arrange-map`).first(), page.locator(`${ARRANGE} .map-art-arrange-cell`).nth(right));
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(2);
    await expect(page.locator(`${ARRANGE} .dialog-summary-total`)).toHaveText('2 × 1 maps');
});

When('I save the picture as {string}', async ({ page }, name: string) => {
    await page.locator(`${ARRANGE} .map-art-arrange-name input`).fill(name);
    await page.locator(`${ARRANGE} .map-art-arrange-save`).click();
    await expect(page.locator(ARRANGE)).toBeHidden();
});

Then('the sync Worker saved {string} as {int} × {int} maps', async ({ page }, name: string, width: number, height: number) => {
    const saved = requests.get(page)?.saved ?? [];
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name, width, height, cells: [expect.objectContaining({ rotation: 0 }), expect.objectContaining({ rotation: 0 })] });
});

Then('the page shows {string} as one picture of {int} × {int} maps', async ({ page }, name: string, width: number, height: number) => {
    await expect(card(page, name).locator('canvas')).toHaveAttribute('width', String(width * 128));
    await expect(card(page, name).locator('canvas')).toHaveAttribute('height', String(height * 128));
});

When('I remove {string} from the website', async ({ page }, name: string) => {
    // Remove is in the viewer, for a larger picture, in a trusted player's browser
    await page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: 'Done' }).click();
    await card(page, name).locator('.map-art-photo-open').click();
    const remove = page.locator('#map-art-dialog').getByRole('button', { name: 'Remove' });
    await remove.click();
    await expect(remove).toHaveText('Remove? Click again');
    await remove.click();
});

Then('the sync Worker removed it', async ({ page }) => {
    await expect.poll(() => requests.get(page)?.removed.length).toBe(1);
    expect(requests.get(page)?.removed[0]).toMatch(/^[0-9a-f]{64}$/u);
});

Then('the page no longer shows {string}', async ({ page }, name: string) => {
    await expect(card(page, name)).toHaveCount(0);
});

/**
 * The group of photos a picture stands in, by the picture's name
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
function groupOf(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-group`).filter({ has: page.locator(`.map-art-photo-open[aria-label="${name}"]`) });
}

/**
 * The names of a group's photos, A to Z
 * @param group - The group
 * @returns Their names
 */
async function namesIn(group: Locator): Promise<string[]> {
    const names = await group.locator('.map-art-photo-open').evaluateAll(photos => photos.map(open => open.getAttribute('aria-label') ?? ''));
    return names.toSorted((a, b) => a.localeCompare(b));
}

Then('a line with its count and colours sets the fire pictures apart', async ({ page }) => {
    const fire = groupOf(page, 'Fire 1');
    await expect(fire.locator('.map-art-group-pill')).toBeVisible();
    await expect(fire.locator('.map-art-group-count')).toHaveText('3 pictures');
    await expect(fire.locator('.map-art-group-dot').first()).toBeVisible();
    // The first group needs no line above it
    await expect(page.locator(`${PAGE} .map-art-group`).first().locator('.map-art-group-divider')).toBeHidden();
});

When('I arrange and drag {string} onto the fire pictures', async ({ page }, name: string) => {
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await drag(page, card(page, name), groupOf(page, 'Fire 2').locator('.map-art-group-divider'));
});

Then('{string} stands with the fire pictures, in a group made by hand', async ({ page }, name: string) => {
    const group = groupOf(page, name);
    await expect.poll(() => namesIn(group)).toEqual(['Fire 1', 'Fire 2', 'Fire 3', name]);
    await expect(group).toHaveAttribute('data-by-hand', 'true');
    await expect(group.locator('.map-art-group-hand')).toHaveText('by hand');
});

Then('the sync Worker was told to put those {int} maps in one group', ({ page }, count: number) => {
    const [move] = requests.get(page)?.grouped ?? [];
    expect(move?.maps).toHaveLength(count);
    expect(move?.to).toMatch(/^[0-9a-f]{16}$/u);
});

When('I ungroup the group of {string}', async ({ page }, name: string) => {
    await groupOf(page, name).locator('.map-art-group-ungroup').click();
});
