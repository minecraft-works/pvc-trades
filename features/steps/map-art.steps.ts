/**
 * Step definitions for map art pictures (ADR-049): the trade rows' picture icons and the Map Art page
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { expect, type Locator, type Page } from '@playwright/test';

import { computeMapSignature, encodeMapSignature } from '../../src/map-art/map-art-signature';
import { mockShopData, openApp } from '../../tests/helpers/app';
import { HISTORY_MAP_ART_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const PAGE = '#map-art-page';
const VIEWER = '#map-art-dialog';
const PLACE = { x: -56, y: 66, z: 55, world: 'overworld' };

/** The picture of docs/sync-protocol.md's example: a sun over the sea */
const EXAMPLE = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-map-art.json', import.meta.url), 'utf8')) as { map: { colors: string } };
const SUNSET = Buffer.from(EXAMPLE.map.colors, 'base64');

/** The sky of the example, its normal shade (light blue × 220 / 255) */
const SKY = [88, 132, 186, 255];

/**
 * A picture as the history Worker serves it, and its hash
 * @param deflated - Raw deflate of the 16,384 indices
 * @returns Its hash and bytes
 */
function served(deflated: Buffer): { readonly hash: string; readonly bytes: Buffer } {
    return { hash: createHash('sha256').update(inflateRawSync(deflated)).digest('hex'), bytes: deflated };
}

/**
 * A picture of one colour
 * @param index - Colour index of every pixel
 * @returns Raw deflate of its indices
 */
function plain(index: number): Buffer {
    return deflateRawSync(new Uint8Array(16_384).fill(index));
}

/**
 * A picture of one colour with dots of its darker shade, like dithering
 * @param index - Colour index of most pixels
 * @returns Raw deflate of its indices
 */
function dotted(index: number): Buffer {
    return deflateRawSync(Uint8Array.from({ length: 16_384 }, (_unused, pixel) => (pixel % 3 === 0 ? index - 1 : index)));
}

/**
 * A picture of one colour with lines of its darker shade
 * @param index - Colour index of most pixels
 * @returns Raw deflate of its indices
 */
function stripes(index: number): Buffer {
    return deflateRawSync(Uint8Array.from({ length: 16_384 }, (_unused, pixel) => (Math.floor(pixel / 128) % 4 === 0 ? index - 1 : index)));
}

/** A larger picture: maps side by side on a wall */
interface MockPiece {
    readonly name: string;
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string };
    readonly width: number;
    readonly height: number;
    readonly cells: readonly ({ readonly picture: Buffer; readonly rotation: number } | null)[];
}

/** A picture in the gallery: sent with or without a link */
interface GalleryPicture {
    readonly picture: Buffer;
    readonly name: string;
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string };
    /** The item frames it hangs in, newest first */
    readonly places?: readonly { readonly x: number; readonly y: number; readonly z: number; readonly world: string }[];
}

/**
 * Serve a map art index and its pictures from the history Worker
 * @param page - Page
 * @param items - The shop's items with pictures; null for a bundle's missing slot
 * @param gallery - Every picture, newest first
 * @param pieces - Larger pictures
 */
async function mockMapArt(page: Page, items: readonly { type: string; name: string; pictures: readonly (Buffer | null)[] }[], gallery: readonly GalleryPicture[] = [], pieces: readonly MockPiece[] = []): Promise<void> {
    const pictures = new Map<string, Buffer>();
    const hashOf = (picture: Buffer): string => {
        const { hash, bytes } = served(picture);
        pictures.set(hash, bytes);
        return hash;
    };
    const index = {
        v: 1,
        shops: [{ ...PLACE, items: items.map(item => ({
            type: item.type,
            name: item.name,
            pictures: item.pictures.map(picture => (picture ? hashOf(picture) : null)),
        })) }],
        gallery: gallery.map(({ picture, name, seen, places = [] }, order) => {
            const at = Math.floor(Date.now() / 1000) - order * 86_400;
            return { hash: hashOf(picture), name, ...(seen && { seen }), places: places.map(place => ({ ...place, at })), at };
        }),
        pieces: pieces.map(({ name, seen, width, height, cells }) => ({
            key: 'e'.repeat(64), name, ...(seen && { seen }), width, height, at: Math.floor(Date.now() / 1000) + 60,
            cells: cells.map(cell => (cell ? [hashOf(cell.picture), cell.rotation] : null)),
        })),
    };
    await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, async (route) => {
        const hash = new URL(route.request().url()).pathname.split('/', 3)[2];
        if (hash === undefined) {
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(index) });
            return;
        }
        if (hash === 'groups') {
            // None made by hand yet; a move shows on the page that made it at once
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ v: 1, groups: {} }) });
            return;
        }
        if (hash === 'signatures') {
            // As the hourly snapshot job signs them (ADR-049 section 14)
            const signatures = Object.fromEntries([...pictures].map(([key, bytes]) => [key, encodeMapSignature(computeMapSignature(inflateRawSync(bytes)))]));
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ v: 1, signatures }) });
            return;
        }
        const bytes = pictures.get(hash);
        await route.fulfill(bytes ? { headers: CORS_HEADERS, contentType: 'application/octet-stream', body: bytes } : { status: 404, headers: CORS_HEADERS });
    });
}

/**
 * A photo of the Map Art page, by its picture's name
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
function photo(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-photo`).filter({ has: page.locator(`.map-art-photo-open[aria-label="${name}"]`) });
}

/**
 * The names of the photos shown, in their order
 * @param page - Page
 * @returns Their pictures' names
 */
function photoNames(page: Page): Promise<(string | null)[]> {
    return page.locator(`${PAGE} .map-art-photo-open`).evaluateAll(photos => photos.map(open => open.getAttribute('aria-label')));
}

/**
 * The viewer showing a picture: its photo is opened when the viewer shows another or none
 * @param page - Page
 * @param name - The picture's name
 * @returns The viewer
 */
async function details(page: Page, name: string): Promise<Locator> {
    const viewer = page.locator(VIEWER);
    if (!(await viewer.isVisible()) || (await viewer.locator('.map-art-viewer-title').textContent()) !== name) {
        await closeViewer(page);
        await photo(page, name).locator('.map-art-photo-open').click();
    }
    await expect(viewer.locator('.map-art-viewer-title')).toHaveText(name);
    return viewer;
}

/**
 * Close the viewer, if it shows
 * @param page - Page
 */
async function closeViewer(page: Page): Promise<void> {
    if (await page.locator(VIEWER).isVisible()) {
        await page.keyboard.press('Escape');
        await expect(page.locator(VIEWER)).toBeHidden();
    }
}

/**
 * The places the viewer shows for a picture: the coordinates of its "Seen at" rows that are visible
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
async function placeRows(page: Page, name: string): Promise<Locator> {
    const viewer = await details(page, name);
    return viewer.locator('.map-art-card-section').first().locator('li .map-art-row-text').filter({ visible: true });
}

function row(page: Page, name: string): Locator {
    return page.locator('.trade-row').filter({ has: page.locator('.result-name', { hasText: name }) });
}

/**
 * A trade of the map art shop: one item for 2 diamonds
 * @param type
 * @param name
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

Then('the row of {string} has a greyed picture icon', async ({ page }, name: string) => {
    // The map art index has loaded once the row of the sent picture has its icon
    await expect(row(page, 'Sunset').locator('.map-art-icon')).toBeEnabled();
    await expect(row(page, name).locator('.map-art-icon')).toBeDisabled();
});

Then('the row of {string} has no picture icon', async ({ page }, name: string) => {
    await expect(row(page, name)).toBeVisible();
    await expect(row(page, name).locator('.map-art-icon')).toHaveCount(0);
});
Given('players sent {string} from a shop and {string} on its own, seen in two item frames', async ({ page }, linked: string, alone: string) => {
    const frame = { x: 812, y: 70, z: -1204, world: 'overworld' };
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: linked, pictures: [SUNSET] }], [
        { picture: plain(29 * 4 + 1), name: alone, seen: frame, places: [frame, { x: 13, y: 79, z: -96, world: 'the_nether' }] },
        { picture: SUNSET, name: linked },
    ]);
});

Given('players saw {string} twice side by side on a wall, the right one upside down, and {string} on its own', async ({ page }, linked: string, alone: string) => {
    await mockMapArt(page, [], [
        { picture: plain(29 * 4 + 1), name: alone },
        { picture: SUNSET, name: linked },
    ], [{ name: 'Wall', width: 2, height: 1, cells: [{ picture: SUNSET, rotation: 0 }, { picture: SUNSET, rotation: 2 }] }]);
});

Given('players sent {string}, {string}, {string} and {string}, newest first, in two colours', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    const names = [first, second, third, fourth];
    // Water, fire, then water and fire with darker dots: like colours not next to each other
    const [water, fire] = [4 * 12 + 2, 4 * 4 + 2];
    const pictures = [plain(water), plain(fire), dotted(water), dotted(fire)];
    await mockMapArt(page, [], names.map((name, at) => ({ picture: pictures[at] ?? plain(water), name })));
});

Given('players sent three pictures of water and three of fire, mixed', async ({ page }) => {
    const [water, fire] = [4 * 12 + 2, 4 * 4 + 2];
    await mockMapArt(page, [], [
        { picture: plain(water), name: 'Water 1' }, { picture: plain(fire), name: 'Fire 1' }, { picture: dotted(water), name: 'Water 2' },
        { picture: dotted(fire), name: 'Fire 2' }, { picture: stripes(water), name: 'Water 3' }, { picture: stripes(fire), name: 'Fire 3' },
    ]);
});

Given('the app is open at the Map Art page', async ({ page }) => {
    await openApp(page, '#map-art');
    // The page opens once the history updates have loaded
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Map Art page', async ({ page }) => {
    await page.locator('#open-map-art').click();
    await expect(page.locator(PAGE)).toBeVisible();
    await expect(page).toHaveURL(/#map-art$/u);
});

When('I sort the map art by {string}', async ({ page }, order: string) => {
    await closeViewer(page);
    await page.locator(`${PAGE} .map-art-sort-select`).selectOption({ label: order });
});

When('I show only the map art for sale', async ({ page }) => {
    await closeViewer(page);
    await page.locator(`${PAGE} .dialog-segment`, { hasText: 'For sale' }).click();
});

Then('the page lists {string} then {string}', async ({ page }, first: string, second: string) => {
    await expect.poll(() => photoNames(page)).toEqual([first, second]);
    await expect(page.locator(`${PAGE} .map-art-page-count`)).toHaveText('2 pictures seen in the game');
});

Then('the page lists {string}, {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    await expect.poll(() => photoNames(page)).toEqual([first, second, third, fourth]);
});

Then('the water pictures stand on a line of their own, and so do the fire pictures', async ({ page }) => {
    const lines = page.locator(`${PAGE} .map-art-photos`);
    await expect(lines).toHaveCount(2);
    const names = async (line: number): Promise<string[]> => {
        const shown = await lines.nth(line).locator('.map-art-photo-open').evaluateAll(photos => photos.map(open => open.getAttribute('aria-label') ?? ''));
        return shown.toSorted((a, b) => a.localeCompare(b));
    };
    // Drawn again after a change: poll until the lines are as expected
    await expect.poll(() => names(0)).toEqual(['Water 1', 'Water 2', 'Water 3']);
    await expect.poll(() => names(1)).toEqual(['Fire 1', 'Fire 2', 'Fire 3']);
    const [first, second] = [await lines.nth(0).boundingBox(), await lines.nth(1).boundingBox()];
    expect(second?.y ?? 0).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0));
});

Then('the page lists only {string}', async ({ page }, name: string) => {
    await expect.poll(() => photoNames(page)).toEqual([name]);
});

Then('{string} is seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveText([first, second]);
});

Then('{string} is for sale at {string}', async ({ page }, name: string, shop: string) => {
    const viewer = await details(page, name);
    const sale = viewer.locator('.map-art-sale');
    await expect(sale.locator('.map-art-sale-line')).toHaveText('2× Diamond → 1× Filled map “Sunset”');
    await expect(sale.locator('.map-art-shop')).toHaveText(shop);
});

Then('the page draws its pictures', async ({ page }) => {
    await closeViewer(page);
    // Drawn as they scroll into view: the top left of each is opaque once its picture is in
    const alphas = (): Promise<(number | undefined)[]> => page.locator(`${PAGE} canvas.map-art-thumb`)
        .evaluateAll(canvases => canvases.map(canvas => (canvas as HTMLCanvasElement).getContext('2d')?.getImageData(0, 0, 1, 1).data[3]));
    await expect.poll(alphas).toEqual([255, 255]);
});

When('I add {string} to the cart from the Map Art page', async ({ page }, name: string) => {
    await closeViewer(page);
    // The photo's faint cart button: the first shop that has it in stock
    await photo(page, name).getByRole('button', { name: /^Add to the cart: 2× Diamond → 1× Filled map “Sunset” at Gallery$/u }).click();
});

Then('{string} is in the cart', async ({ page }, name: string) => {
    await expect(photo(page, name).locator('.map-art-photo-buy')).toHaveAccessibleName('In the cart');
    const viewer = await details(page, name);
    await expect(viewer.locator('.map-art-add')).toHaveText('\u2713 In cart');
    await expect.poll(() => page.evaluate(() => globalThis.__cartStore.items.length)).toBe(1);
});

When('I go back from the Map Art page', async ({ page }) => {
    await closeViewer(page);
    await page.keyboard.press('Escape');
});

Then('the trades show again', async ({ page }) => {
    await expect(page.locator(PAGE)).toBeHidden();
    await expect(page).not.toHaveURL(/#/u);
    await expect(page.locator('#open-map-art')).toBeFocused();
    await expect(page.locator('main')).not.toHaveAttribute('inert');
});

When('I show where {string} hangs in the Nether on the map', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    const viewer = await details(page, name);
    await viewer.getByRole('button', { name: /in the Nether/u }).click();
});

Then('the map shows {string} in the Nether', async ({ page }, name: string) => {
    await expect(page.locator('#map-title')).toHaveText(name);
    await expect(page.locator('#map-coords')).toContainText('13, 79, -96');
});

Then('the page shows the wall as one picture of {int} × {int} maps', async ({ page }, width: number, height: number) => {
    const wall = photo(page, 'Wall');
    await expect(wall.locator('canvas')).toHaveAttribute('width', String(width * 128));
    await expect(wall.locator('canvas')).toHaveAttribute('height', String(height * 128));
    // A photo as wide as its picture's shape
    const box = await wall.boundingBox();
    expect(Math.round((box?.width ?? 0) / (box?.height ?? 1))).toBe(width / height);
    const viewer = await details(page, 'Wall');
    await expect(viewer.locator('.map-art-card-meta')).toHaveText(new RegExp(`^${String(width)} × ${String(height)} maps · `, 'u'));
    await closeViewer(page);
});

Then('the right map is drawn upside down', async ({ page }) => {
    const pixel = (x: number): Promise<number[]> => photo(page, 'Wall').locator('canvas')
        .evaluate((canvas: HTMLCanvasElement, at: number) => [...(canvas.getContext('2d')?.getImageData(at, 0, 1, 1).data ?? [])], x);
    // The left map's top is sky; the right one, turned half round, shows its sea at the top
    await expect.poll(() => pixel(0)).toEqual(SKY);
    await expect.poll(() => pixel(128)).toEqual([55, 55, 220, 255]);
});
Given('players saw {string} in {int} item frames', async ({ page }, name: string, count: number) => {
    const places = Array.from({ length: count }, (_unused, index) => ({ x: (index + 1) * 100, y: 64, z: 0, world: 'overworld' }));
    await mockMapArt(page, [], [{ picture: plain(29 * 4 + 1), name, places }]);
});

Then('{string} shows {int} places and {string}', async ({ page }, name: string, count: number, more: string) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveCount(count);
    const viewer = await details(page, name);
    await expect(viewer.getByRole('button', { name: more })).toHaveAttribute('aria-expanded', 'false');
});

When('I show more places of {string}', async ({ page }, name: string) => {
    const viewer = await details(page, name);
    await viewer.getByRole('button', { name: /^Show \d+ more$/u }).click();
});

Then('{string} shows all {int} places, newest first', async ({ page }, name: string, count: number) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveText(Array.from({ length: count }, (_unused, index) => `${String((index + 1) * 100)}, 64, 0`));
    const viewer = await details(page, name);
    await expect(viewer.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');
});

When('I choose small photos', async ({ page }) => {
    await page.locator(`${PAGE} [aria-label="Photo size"] .dialog-segment`, { hasText: 'S' }).click();
});

Then('the photos are small and show no text', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-page-body`)).toHaveAttribute('data-size', 'small');
    await expect(page.locator(`${PAGE} [aria-label="Photo size"] [aria-checked="true"]`)).toHaveText('S');
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveCount(2);
    const heights = await page.locator(`${PAGE} .map-art-photo`).evaluateAll(photos => photos.map(each => each.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThan(150);
    await expect(page.locator(`${PAGE} .map-art-photos`)).toHaveText('');
});

/** Where the photos were before one opened, and how to measure them again */
const photosBefore = new WeakMap<Page, { readonly before: string; readonly boxes: () => Promise<string> }>();

When('I open the photo {string}', async ({ page }, name: string) => {
    const boxes = (): Promise<string> => page.locator(`${PAGE} .map-art-photo`).evaluateAll(photos => JSON.stringify(photos.map((each) => {
        const { x, y, width, height } = each.getBoundingClientRect();
        return [x, y, width, height];
    })));
    const before = await boxes();
    await photo(page, name).locator('.map-art-photo-open').click();
    await expect(page.locator(VIEWER)).toBeVisible();
    photosBefore.set(page, { before, boxes });
});

Then('the viewer shows {string} large, seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    const viewer = page.locator(VIEWER);
    await expect(viewer.locator('.map-art-viewer-title')).toHaveText(name);
    await expect(viewer.locator('.map-art-card-section').first().locator('li .map-art-row-text')).toHaveText([first, second]);
    // Drawn once its picture is in, and far larger than its photo
    const canvas = viewer.locator('canvas.map-art-viewer-picture');
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.getContext('2d')?.getImageData(4, 4, 1, 1).data[3])).toBe(255);
    const box = await canvas.boundingBox();
    expect(box?.height).toBeGreaterThan(400);
});

Then('the photos stayed where they were', async ({ page }) => {
    const measured = photosBefore.get(page);
    expect(measured).toBeDefined();
    expect(await measured?.boxes()).toBe(measured?.before);
});

When('I go to the next photo', async ({ page }) => {
    await page.keyboard.press('ArrowRight');
});

Then('the viewer shows {string}', async ({ page }, name: string) => {
    await expect(page.locator(`${VIEWER} .map-art-viewer-title`)).toHaveText(name);
});

When('I close the viewer', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect(page.locator(VIEWER)).toBeHidden();
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Map Art page again', async ({ page }) => {
    await page.reload();
    await expect(page.locator(`${PAGE} .map-art-photo`).first()).toBeVisible();
});