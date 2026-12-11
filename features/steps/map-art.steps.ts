/**
 * Step definitions for map art pictures (ADR-049): in the trade details and on the Map Art page
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { expect, type Locator, type Page } from '@playwright/test';

import { mockShopData, openApp } from '../../tests/helpers/app';
import { HISTORY_MAP_ART_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const DETAILS = '#trade-details-dialog';
const PAGE = '#map-art-page';
const DETAILS_DIALOG = '#map-art-dialog';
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

/** A larger picture: maps side by side on a wall */
interface MockPiece {
    readonly name: string;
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
        pieces: pieces.map(({ name, width, height, cells }) => ({
            key: 'e'.repeat(64), name, width, height, at: Math.floor(Date.now() / 1000) + 60,
            cells: cells.map(cell => (cell ? [hashOf(cell.picture), cell.rotation] : null)),
        })),
    };
    await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, async (route) => {
        const hash = new URL(route.request().url()).pathname.split('/', 3)[2];
        if (hash === undefined) {
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(index) });
            return;
        }
        const bytes = pictures.get(hash);
        await route.fulfill(bytes ? { headers: CORS_HEADERS, contentType: 'application/octet-stream', body: bytes } : { status: 404, headers: CORS_HEADERS });
    });
}

function card(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-card`).filter({ has: page.locator('.map-art-card-title', { hasText: name }) });
}

/**
 * The places a card shows: the coordinates of its "Seen at" rows that are visible
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
function placeRows(page: Page, name: string): Locator {
    return card(page, name).locator('.map-art-card-section').first().locator('li .map-art-row-text').filter({ visible: true });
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

Given('the app is open', async ({ page }) => {
    await openApp(page);
});

When('I open the details of {string}', async ({ page }, name: string) => {
    // The details button comes once the history updates have loaded the map art index
    const button = row(page, name).locator('.result-name .info-icon');
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.locator(DETAILS)).toBeVisible();
});

Then('the details show {int} map art picture(s)', async ({ page }, count: number) => {
    await expect(page.locator(`${DETAILS} .map-art-picture`)).toHaveCount(count);
});

Then('the details show {int} map art pictures and {int} empty square(s)', async ({ page }, pictures: number, empty: number) => {
    await expect(page.locator(`${DETAILS} .map-art-picture`)).toHaveCount(pictures);
    await expect(page.locator(`${DETAILS} .map-art-grid > *`).nth(1)).toHaveClass('map-art-missing');
    await expect(page.locator(`${DETAILS} .map-art-missing`)).toHaveCount(empty);
});

Then('the picture is drawn in the game\'s colours', async ({ page }) => {
    const canvas = page.locator(`${DETAILS} .map-art-picture`).first();
    await expect(canvas).toHaveAccessibleName('Map art “Sunset”, map 1 of 1');
    // Drawn once the picture has loaded: the top left is sky
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => [...(element.getContext('2d')?.getImageData(0, 0, 1, 1).data ?? [])])).toEqual(SKY);
});

Then('the row of {string} has no details button', async ({ page }, name: string) => {
    // The map art index has loaded once the row of the sent picture has its button
    await expect(row(page, 'Sunset').locator('.info-icon')).toBeVisible();
    await expect(row(page, name)).toBeVisible();
    await expect(row(page, name).locator('.info-icon')).toHaveCount(0);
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

When('I show only the map art for sale', async ({ page }) => {
    await page.locator(`${PAGE} .dialog-segment`, { hasText: 'For sale' }).click();
});

Then('the page lists {string} then {string}', async ({ page }, first: string, second: string) => {
    await expect(page.locator(`${PAGE} .map-art-card-title`)).toHaveText([first, second]);
    await expect(page.locator(`${PAGE} .map-art-page-count`)).toHaveText('2 pictures seen in the game');
});

Then('the page lists only {string}', async ({ page }, name: string) => {
    await expect(page.locator(`${PAGE} .map-art-card-title`)).toHaveText([name]);
});

Then('{string} is seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    await expect(placeRows(page, name)).toHaveText([first, second]);
});

Then('{string} is for sale at {string}', async ({ page }, name: string, shop: string) => {
    const sale = card(page, name).locator('.map-art-sale');
    await expect(sale.locator('.map-art-sale-line')).toHaveText('2× Diamond → 1× Filled map “Sunset”');
    await expect(sale.locator('.map-art-shop')).toHaveText(shop);
});

Then('the page draws its pictures', async ({ page }) => {
    // Drawn as they scroll into view: the top left of each is opaque once its picture is in
    const alphas = (): Promise<(number | undefined)[]> => page.locator(`${PAGE} canvas.map-art-thumb`)
        .evaluateAll(canvases => canvases.map(canvas => (canvas as HTMLCanvasElement).getContext('2d')?.getImageData(0, 0, 1, 1).data[3]));
    await expect.poll(alphas).toEqual([255, 255]);
});

When('I add {string} to the cart from the Map Art page', async ({ page }, name: string) => {
    await card(page, name).getByRole('button', { name: /to the cart$/u }).click();
});

Then('{string} is in the cart', async ({ page }, name: string) => {
    await expect(card(page, name).locator('.map-art-add')).toHaveText('\u2713 In cart');
    await expect.poll(() => page.evaluate(() => globalThis.__cartStore.items.length)).toBe(1);
});

When('I go back from the Map Art page', async ({ page }) => {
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
    await card(page, name).getByRole('button', { name: /in the Nether/u }).click();
});

Then('the map shows {string} in the Nether', async ({ page }, name: string) => {
    await expect(page.locator('#map-title')).toHaveText(name);
    await expect(page.locator('#map-coords')).toContainText('13, 79, -96');
});

Then('the page shows the wall as one picture of {int} × {int} maps', async ({ page }, width: number, height: number) => {
    const wall = card(page, 'Wall');
    await expect(wall.locator('.map-art-card-meta')).toHaveText(new RegExp(`^${String(width)} × ${String(height)} maps · `, 'u'));
    await expect(wall.locator('canvas')).toHaveAttribute('width', String(width * 128));
    await expect(wall.locator('canvas')).toHaveAttribute('height', String(height * 128));
});

Then('the right map is drawn upside down', async ({ page }) => {
    const pixel = (x: number): Promise<number[]> => card(page, 'Wall').locator('canvas')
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
    await expect(placeRows(page, name)).toHaveCount(count);
    await expect(card(page, name).getByRole('button', { name: more })).toHaveAttribute('aria-expanded', 'false');
});

When('I show more places of {string}', async ({ page }, name: string) => {
    await card(page, name).getByRole('button', { name: /^Show \d+ more$/u }).click();
});

Then('{string} shows all {int} places, newest first', async ({ page }, name: string, count: number) => {
    await expect(placeRows(page, name)).toHaveText(Array.from({ length: count }, (_unused, index) => `${String((index + 1) * 100)}, 64, 0`));
    await expect(card(page, name).getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');
});
When('I choose small cards', async ({ page }) => {
    await page.locator(`${PAGE} [aria-label="Card size"] .dialog-segment`, { hasText: 'S' }).click();
});

Then('the cards are small and show no places', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-page-body`)).toHaveAttribute('data-size', 'small');
    await expect(page.locator(`${PAGE} [aria-label="Card size"] [aria-checked="true"]`)).toHaveText('S');
    await expect(page.locator(`${PAGE} .map-art-card`)).toHaveCount(2);
    const widths = await page.locator(`${PAGE} .map-art-card`).evaluateAll(cards => cards.map(card => card.getBoundingClientRect().width));
    expect(Math.max(...widths)).toBeLessThan(250);
    await expect(page.locator(`${PAGE} .map-art-card-details`).filter({ visible: true })).toHaveCount(0);
});

/** Where the cards were before a small card opened, and how to measure them again */
const cardsBefore = new WeakMap<Page, { readonly before: string; readonly boxes: () => Promise<string> }>();

When('I open the small card {string}', async ({ page }, name: string) => {
    const boxes = (): Promise<string> => page.locator(`${PAGE} .map-art-card`).evaluateAll(cards => JSON.stringify(cards.map((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return [x, y, width, height];
    })));
    const before = await boxes();
    await card(page, name).getByRole('button', { name: `Details of ${name}` }).click();
    await expect(page.locator(DETAILS_DIALOG)).toBeVisible();
    cardsBefore.set(page, { before, boxes });
});

Then('the details of {string} show it is seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    const dialog = page.locator(DETAILS_DIALOG);
    await expect(dialog.locator('.dialog-title')).toContainText(name);
    await expect(dialog.locator('.map-art-card-section').first().locator('li .map-art-row-text')).toHaveText([first, second]);
    // Drawn once its picture is in
    await expect.poll(() => dialog.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.getContext('2d')?.getImageData(4, 4, 1, 1).data[3])).toBe(255);
});

Then('the cards stayed where they were', async ({ page }) => {
    const measured = cardsBefore.get(page);
    expect(measured).toBeDefined();
    expect(await measured?.boxes()).toBe(measured?.before);
});

When('I close the details', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect(page.locator(DETAILS_DIALOG)).toBeHidden();
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Map Art page again', async ({ page }) => {
    await page.reload();
    await expect(page.locator(`${PAGE} .map-art-card`).first()).toBeVisible();
});