/**
 * Step definitions for map art pictures in the trade details (ADR-049)
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { expect, type Locator, type Page } from '@playwright/test';

import { mockShopData, openApp } from '../../tests/helpers/app';
import { HISTORY_MAP_ART_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const DETAILS = '#trade-details-dialog';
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
 * Serve a map art index and its pictures from the history Worker
 * @param page - Page
 * @param items - The shop's items with pictures; null for a bundle's missing slot
 */
async function mockMapArt(page: Page, items: readonly { type: string; name: string; pictures: readonly (Buffer | null)[] }[]): Promise<void> {
    const pictures = new Map<string, Buffer>();
    const index = { v: 1, shops: [{ ...PLACE, items: items.map(item => ({
        type: item.type,
        name: item.name,
        pictures: item.pictures.map((picture) => {
            if (!picture) { return null; }
            const { hash, bytes } = served(picture);
            pictures.set(hash, bytes);
            return hash;
        }),
    })) }] };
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
