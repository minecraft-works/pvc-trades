/**
 * Step definitions for arranging map art by hand (ADR-049 section 11): a
 * trusted player drags maps into one larger picture on the Map Art page,
 * saved through the sync Worker; what happens when the Worker refuses
 */
import { expect, type Page } from '@playwright/test';

import { SYNC_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { ARRANGE, drag, FIRE, mockMapArt, PAGE, photo, plain, SUNSET, VIEWER, WATER } from './helpers/map-art';
import { pairWithTrustedAccount, SYNC_CORS_HEADERS as CORS_HEADERS, syncRequests } from './helpers/map-art-sync';
import { failUntilBack } from './helpers/outage';
import { swipe } from './helpers/touch';

/**
 * The map last dropped on the grid, by page: the next drop goes beside it
 */
const lastDrop = new WeakMap<Page, number>();

Given('this browser is paired with a trusted account', async ({ page }) => {
    await pairWithTrustedAccount(page);
});

/** How the sync Worker refuses a change, by what the step calls it */
const REFUSALS: Readonly<Record<string, { readonly status: number; readonly error: string }>> = {
    'a map is missing': { status: 409, error: 'missing-pictures' },
    'too many changes': { status: 429, error: 'rate-limited' },
    'not trusted': { status: 403, error: 'not-trusted' },
};

Given(/^the sync Worker refuses map art changes: (a map is missing|too many changes|not trusted)$/u, async ({ page }, reason: unknown) => {
    const { status, error } = REFUSALS[String(reason)] ?? { status: 500, error: 'internal' };
    await failUntilBack(page, SYNC_ROUTE_PATTERN, async (route) => {
        const request = route.request();
        if (request.method() === 'OPTIONS' || !new URL(request.url()).pathname.startsWith('/map-art/')) {
            await route.fallback();
            return;
        }
        await route.fulfill({ status, headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ error }) });
    });
});

Given('the sync Worker cannot be reached', async ({ page }) => {
    await failUntilBack(page, SYNC_ROUTE_PATTERN, async (route) => {
        await (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('internetdisconnected'));
    });
});

When('I pick {string} and {string} to arrange', async ({ page }, first: string, second: string) => {
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await photo(page, first).locator('.map-art-card-select').click();
    await photo(page, second).locator('.map-art-card-select').click();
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

When('I try to save the picture as {string}', async ({ page }, name: string) => {
    await page.locator(`${ARRANGE} .map-art-arrange-name input`).fill(name);
    await page.locator(`${ARRANGE} .map-art-arrange-save`).click();
});

When('I save the picture again', async ({ page }) => {
    await page.locator(`${ARRANGE} .map-art-arrange-save`).click();
    await expect(page.locator(ARRANGE)).toBeHidden();
});

Then('the arrange dialog still holds the picture of {int} × {int} maps, named {string}', async ({ page }, width: number, height: number, name: string) => {
    await expect(page.locator(ARRANGE)).toBeVisible();
    await expect(page.locator(`${ARRANGE} .dialog-summary-total`)).toHaveText(`${String(width)} × ${String(height)} maps`);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(width * height);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-name input`)).toHaveValue(name);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-save`)).toBeEnabled();
});

Then('the sync Worker saved {string} as {int} × {int} maps', async ({ page }, name: string, width: number, height: number) => {
    const saved = syncRequests(page).saved;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name, width, height, cells: [expect.objectContaining({ rotation: 0 }), expect.objectContaining({ rotation: 0 })] });
});

Then('the page shows {string} as one picture of {int} × {int} maps', async ({ page }, name: string, width: number, height: number) => {
    await expect(photo(page, name).locator('canvas')).toHaveAttribute('width', String(width * 128));
    await expect(photo(page, name).locator('canvas')).toHaveAttribute('height', String(height * 128));
});

When('I remove {string} from the website', async ({ page }, name: string) => {
    // Remove is in the viewer, for a larger picture, in a trusted player's browser
    const done = page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: 'Done' });
    if (await done.isVisible()) { await done.click(); }
    await photo(page, name).locator('.map-art-photo-open').click();
    const remove = page.locator(VIEWER).getByRole('button', { name: 'Remove' });
    await remove.click();
    await expect(remove).toHaveText('Remove? Click again');
    await remove.click();
});

Then('the sync Worker removed it', async ({ page }) => {
    await expect.poll(() => syncRequests(page).removed.length).toBe(1);
    expect(syncRequests(page).removed[0]).toMatch(/^[0-9a-f]{64}$/u);
});

Then('the page no longer shows {string}', async ({ page }, name: string) => {
    await expect(photo(page, name)).toHaveCount(0);
});

Then('the page still shows {string}', async ({ page }, name: string) => {
    await page.keyboard.press('Escape');
    await expect(page.locator(VIEWER)).toBeHidden();
    await expect(photo(page, name)).toHaveCount(1);
});

When('I fix the layout of {string}', async ({ page }, name: string) => {
    await photo(page, name).locator('.map-art-photo-open').click();
    await page.locator(VIEWER).getByRole('button', { name: 'Fix layout' }).click();
    await expect(page.locator(VIEWER)).toBeHidden();
    await expect(page.locator(ARRANGE)).toBeVisible();
});

Then('the arrange dialog starts from its layout of {int} × {int} maps, none waiting', async ({ page }, width: number, height: number) => {
    await expect(page.locator(`${ARRANGE} .dialog-summary-total`)).toHaveText(`${String(width)} × ${String(height)} maps`);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(width * height);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-tray`)).toContainText('Every map is in the picture.');
    // The right map was upside down on the wall
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`).nth(1)).toHaveAccessibleName(/, turned 180°\./u);
});

When('I press Enter on the first waiting map, {int} times', async ({ page }, times: number) => {
    for (let press = 0; press < times; press++) {
        const placed = await page.locator(`${ARRANGE} .map-art-arrange-cell--map`).count();
        await page.locator(`${ARRANGE} .map-art-arrange-map`).first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(placed + 1);
    }
});

/** 0-based index of an ordinal word */
const ORDINALS: Readonly<Record<string, number>> = { first: 0, second: 1, third: 2 };

When('I press {word} on the {word} placed map', async ({ page }, key: string, ordinal: string) => {
    const map = page.locator(`${ARRANGE} .map-art-arrange-cell--map`).nth(ORDINALS[ordinal] ?? 0);
    await map.focus();
    await page.keyboard.press(key);
});

Then('the {word} placed map is turned {int}°', async ({ page }, ordinal: string, degrees: number) => {
    const map = page.locator(`${ARRANGE} .map-art-arrange-cell--map`).nth(ordinal === 'first' ? 0 : 1);
    await expect(map).toHaveAccessibleName(new RegExp(`, turned ${String(degrees)}°\\.`, 'u'));
});

Then('{int} map(s) wait(s) to be placed, and {int} is/are placed', async ({ page }, waiting: number, placed: number) => {
    await expect(page.locator(`${ARRANGE} .map-art-arrange-map`)).toHaveCount(waiting);
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(placed);
});

When('I tap the first waiting map onto the grid', async ({ page }) => {
    await page.locator(`${ARRANGE} .map-art-arrange-map`).first().tap();
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(1);
});

When('I drag the next map with a finger to the right of it', async ({ page }) => {
    const placed = Number(await page.locator(`${ARRANGE} .map-art-arrange-cell--map`).getAttribute('data-cell'));
    const [from, to] = [await page.locator(`${ARRANGE} .map-art-arrange-map`).first().boundingBox(), await page.locator(`${ARRANGE} .map-art-arrange-cell`).nth(placed + 1).boundingBox()];
    if (!from || !to) { throw new Error('Nothing to drag, or nowhere to drop it'); }
    await swipe(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height / 2 });
    await expect(page.locator(`${ARRANGE} .map-art-arrange-cell--map`)).toHaveCount(2);
    await expect(page.locator(`${ARRANGE} .dialog-summary-total`)).toHaveText('2 × 1 maps');
});

When('I tap Save, naming the picture {string}', async ({ page }, name: string) => {
    await page.locator(`${ARRANGE} .map-art-arrange-name input`).fill(name);
    await page.locator(`${ARRANGE} .map-art-arrange-save`).tap();
    await expect(page.locator(ARRANGE)).toBeHidden();
});

When('I turn Arrange on in a window {int} pixels tall', async ({ page }, height: number) => {
    await page.setViewportSize({ width: 390, height });
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await expect(page.locator(`${PAGE} .map-art-arrange-bar`)).toBeVisible();
});

When('a toast shows', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => typeof globalThis.__showToast)).toBe('function');
    await page.evaluate(() => { globalThis.__showToast({ message: 'Saved', timeoutMs: 0 }); });
    await expect(page.locator('#toast-region .toast')).toBeVisible();
});

When('I scroll the page to its {word}', async ({ page }, end: string) => {
    await page.evaluate((top) => { globalThis.scrollTo(0, top ? 0 : document.documentElement.scrollHeight); }, end === 'top');
});

Then('the toast stands above the Arrange bar', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => {
        const toast = document.querySelector('#toast-region .toast')?.getBoundingClientRect();
        const bar = document.querySelector('.map-art-arrange-bar')?.getBoundingClientRect();
        return toast !== undefined && bar !== undefined && toast.bottom <= bar.top;
    })).toBe(true);
});

When('I scroll halfway down the Map Art page', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator(`${PAGE} .map-art-photo`).first()).toBeVisible();
    await page.evaluate(() => {
        globalThis.scrollTo(0, Math.round((document.documentElement.scrollHeight - globalThis.innerHeight) / 2));
        Object.assign(globalThis, { __arrangedAt: globalThis.scrollY });
    });
    expect(await page.evaluate(() => globalThis.scrollY)).toBeGreaterThan(200);
});

When('I pick two visible pictures to arrange', async ({ page }) => {
    const picked = await page.evaluate(() => {
        const topBar = document.querySelector('#map-art-page .map-art-page-bar')?.getBoundingClientRect().bottom ?? 0;
        const bottomBar = document.querySelector('#map-art-page .map-art-arrange-bar')?.getBoundingClientRect().top ?? globalThis.innerHeight;
        const visible = [...document.querySelectorAll<HTMLElement>('#map-art-page .map-art-photo')].filter((item) => {
            const rect = item.getBoundingClientRect();
            const mid = (rect.top + rect.bottom) / 2;
            return mid >= topBar && mid <= bottomBar;
        });
        if (visible.length < 2) { return []; }
        return visible.slice(0, 2).map(item => item.dataset['hash'] ?? '');
    });
    expect(picked).toHaveLength(2);
    for (const hash of picked) {
        await page.locator(`${PAGE} .map-art-photo[data-hash="${hash}"] .map-art-card-select`).click();
    }
    await expect(page.locator(`${PAGE} .map-art-arrange-count`)).toHaveText('2 maps picked');
    await page.evaluate(() => { Object.assign(globalThis, { __arrangedAt: globalThis.scrollY }); });
    await page.locator(`${PAGE} .map-art-arrange-go`).click();
    await expect(page.locator(ARRANGE)).toBeVisible();
});

Then('{string} is visible in the window, clear of the bars', async ({ page }, name: string) => {
    const card = photo(page, name);
    await expect(card).toBeVisible();
    await expect.poll(() => card.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const headerBottom = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
        const pageBarBottom = document.querySelector('#map-art-page .map-art-page-bar')?.getBoundingClientRect().bottom ?? 0;
        const topClear = Math.max(0, headerBottom, pageBarBottom);
        const arrangeBar = document.querySelector<HTMLElement>('#map-art-page .map-art-arrange-bar');
        const bottomClear = arrangeBar && !arrangeBar.hidden ? arrangeBar.getBoundingClientRect().top : globalThis.innerHeight;
        return {
            top: Math.round(rect.top),
            bottom: Math.round(rect.bottom),
            topClear: Math.round(topClear),
            bottomClear: Math.round(bottomClear),
            visible: rect.top >= topClear - 1 && rect.bottom <= bottomClear + 1,
        };
    })).toMatchObject({ visible: true });
});

Then('the page stayed near where I was', async ({ page }) => {
    const { before, after } = await page.evaluate(() => ({
        before: (globalThis as unknown as { __arrangedAt?: number }).__arrangedAt ?? 0,
        after: globalThis.scrollY,
    }));
    // Within one viewport height of where the player was (didn't jump to top or bottom)
    expect(Math.abs(after - before)).toBeLessThan(500);
});

Given('players saw a wall of 1 × 2 maps and a single map {string} hanging in item frames', async ({ page }, extra: string) => {
    const top = { x: -6835, y: 66, z: 5848, world: 'overworld' };
    const bottom = { x: -6835, y: 65, z: 5848, world: 'overworld' };
    const side = { x: -6834, y: 65, z: 5848, world: 'overworld' };
    const upper = plain(WATER);
    const lower = plain(FIRE);
    await mockMapArt(page, [], [
        { picture: upper, name: 'Top', seen: top, places: [top] },
        { picture: lower, name: 'Bottom', seen: bottom, places: [bottom] },
        { picture: SUNSET, name: extra, seen: side, places: [side] },
    ], [{ name: 'Wall', width: 1, height: 2, seen: top, places: [top], cells: [{ picture: upper, rotation: 0 }, { picture: lower, rotation: 0 }] }]);
});

When('I open Arrange for the picked maps', async ({ page }) => {
    await page.locator(`${PAGE} .map-art-arrange-go`).click();
    await expect(page.locator(ARRANGE)).toBeVisible();
});

Given('players saw a wall of 3 × 1 maps, {string}, {string} and {string}, hanging in item frames', async ({ page }, left: string, middle: string, right: string) => {
    const frames = [
        { x: 100, y: 70, z: 200, world: 'overworld' },
        { x: 101, y: 70, z: 200, world: 'overworld' },
        { x: 102, y: 70, z: 200, world: 'overworld' },
    ] as const;
    const pictures = [plain(WATER), plain(FIRE), SUNSET] as const;
    await mockMapArt(page, [], [
        { picture: pictures[0], name: left, seen: frames[0], places: [frames[0]] },
        { picture: pictures[1], name: middle, seen: frames[1], places: [frames[1]] },
        { picture: pictures[2], name: right, seen: frames[2], places: [frames[2]] },
    ], [{
        name: 'Wall', width: 3, height: 1, seen: frames[0], places: [frames[0]],
        cells: pictures.map(picture => ({ picture, rotation: 0 })),
    }]);
});

Then('the page shows {string} on its own', async ({ page }, name: string) => {
    await expect(photo(page, name).locator('canvas')).toHaveAttribute('width', '128');
    await expect(photo(page, name).locator('canvas')).toHaveAttribute('height', '128');
});

Given('players saw two 1 × 2 walls, {string} and {string}, hanging in item frames', async ({ page }, first: string, second: string) => {
    const leftTop = { x: 200, y: 71, z: 300, world: 'overworld' };
    const leftBottom = { x: 200, y: 70, z: 300, world: 'overworld' };
    const rightTop = { x: 201, y: 71, z: 300, world: 'overworld' };
    const rightBottom = { x: 201, y: 70, z: 300, world: 'overworld' };
    const [a, b, c, d] = [plain(WATER), plain(FIRE), plain(4 * 1 + 2), plain(4 * 2 + 2)] as const;
    await mockMapArt(page, [], [
        { picture: a, name: 'A', seen: leftTop, places: [leftTop] },
        { picture: b, name: 'B', seen: leftBottom, places: [leftBottom] },
        { picture: c, name: 'C', seen: rightTop, places: [rightTop] },
        { picture: d, name: 'D', seen: rightBottom, places: [rightBottom] },
    ], [
        { name: first, width: 1, height: 2, seen: leftTop, places: [leftTop], cells: [{ picture: a, rotation: 0 }, { picture: b, rotation: 0 }] },
        { name: second, width: 1, height: 2, seen: rightTop, places: [rightTop], cells: [{ picture: c, rotation: 0 }, { picture: d, rotation: 0 }] },
    ]);
});

When('I cancel the arrange dialog', async ({ page }) => {
    await page.locator(ARRANGE).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator(ARRANGE)).toBeHidden();
});