/**
 * Progressive Web App (ADR-026), run against a build by playwright.pwa.config.ts:
 * the service worker installs, precaches the app shell, serves the last shop data
 * offline, never stores live data, and offers a reload for a new version.
 *
 * Requests made by the service worker are only seen by `context.route`, so every
 * mock here is on the context.
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BrowserContext, Page } from '@playwright/test';

import { encodeShare } from '../src/cart/share-codec';
import { PWA_STORED_AT_HEADER } from '../src/constants/pwa';
import { STORAGE_KEYS } from '../src/constants/storage-keys';
import { HISTORY_ROUTE_PATTERN, PLAYERS_ROUTE_PATTERN, TELEMETRY_ROUTE_PATTERN } from './helpers/endpoints';
import { expect, test } from './helpers/global-setup';
import { buildTestConfig } from './helpers/test-config';

const SHOP_DATA = {
    data: [
        {
            location: '100.0, 64.0, 200.0',
            world: 'world',
            recipes: [
                { resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 10 },
                { resultItem: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 16 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 4 }, stock: 64 },
            ],
        },
    ],
};

/** The built service worker that `vite preview` serves (outDir in playwright.pwa.config.ts) */
const SW_FILE = path.join('dist-pwa', 'sw.js');
const TILE_URL = 'https://web.peacefulvanilla.club/maps/tiles/minecraft_overworld/3/0_0.png';
const PLAYERS_URL = 'https://pvc-players.minecraft-works.workers.dev/';
const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** The next version of the shop data: one more trade, and fewer diamonds in stock */
const SHOP_DATA_V2 = {
    data: [
        {
            location: '100.0, 64.0, 200.0',
            world: 'world',
            recipes: [
                { resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 3 },
                { resultItem: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 16 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 4 }, stock: 64 },
                { resultItem: { type: 'GOLD_INGOT', name: 'Gold Ingot', amount: 8 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 4 }, stock: 32 },
            ],
        },
    ],
};

/**
 * A shop of its own selling one diamond for some emeralds
 * @param x - Its X coordinate
 * @param price - Emeralds per diamond
 * @returns Shop data entry
 */
function diamondShop(x: number, price: number): (typeof SHOP_DATA)['data'][number] {
    return {
        location: `${String(x)}.0, 64.0, 200.0`,
        world: 'world',
        recipes: [{ resultItem: { type: 'DIAMOND', name: '', amount: 1 }, item1: { type: 'EMERALD', name: '', amount: price }, stock: 10 }],
    };
}

/** What the mocked shop data server answers */
interface Network {
    /** The shop data is unreachable (`context.setOffline` doesn't stop mocked routes) */
    offline: boolean;
    /** Fail this many of the next shop data requests like a lost connection */
    failures: number;
    /** The shop data now on the server */
    data: typeof SHOP_DATA;
    etag: string;
    /** Answer after this long */
    delayMs: number;
}

/** How the mocked shop data server starts each test */
const FIRST_VERSION: Network = { offline: false, failures: 0, data: SHOP_DATA, etag: '"shops-v1"', delayMs: 0 };

/**
 * Start the next visit with the service worker's stored copy, as on a page's
 * first load (that path can't be taken under Playwright: routing disables the
 * HTTP cache, so the service worker sees every request as a refresh). The
 * first request fails, so the service worker answers with its copy; the
 * refresh that follows gets the next version, a bit later.
 * @param network - Mocked shop data server
 */
function startWithStoredCopy(network: Network): void {
    Object.assign(network, { failures: 1, data: SHOP_DATA_V2, etag: '"shops-v2"', delayMs: 1000 });
}

/**
 * Mock config, shop data and the Workers for the page and its service worker
 * @param context - Browser context
 * @param network - The shop data and how it is answered
 */
async function mockEndpoints(context: BrowserContext, network: Network): Promise<void> {
    await context.route('**/config.json', route => route.fulfill({ json: buildTestConfig() }));
    await context.route('**/data.json', async (route) => {
        if (network.offline || network.failures > 0) {
            network.failures = Math.max(0, network.failures - 1);
            await route.abort('internetdisconnected');
            return;
        }
        const { data, etag, delayMs } = network;
        if (delayMs > 0) { await new Promise((resolve) => { setTimeout(resolve, delayMs); }); }
        await route.fulfill({ json: data, headers: { ETag: etag } });
    });
    await context.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({ json: { players: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await context.route(HISTORY_ROUTE_PATTERN, route => route.fulfill({ json: { points: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await context.route(TELEMETRY_ROUTE_PATTERN, route => route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await context.route('**/maps/tiles/**', route => route.fulfill({ body: ONE_PIXEL_PNG, contentType: 'image/png' }));
}

/**
 * Open the app and wait until the service worker controls it (the first
 * visit is claimed without a reload)
 * @param page - Page
 */
async function openControlled(page: Page): Promise<void> {
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

/**
 * URLs stored in each cache of the origin
 * @param page - Page
 * @returns Cache name → stored URLs
 */
function cacheContents(page: Page): Promise<Record<string, string[]>> {
    return page.evaluate(async () => {
        const contents: Record<string, string[]> = {};
        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            const requests = await cache.keys();
            contents[name] = requests.map(request => request.url);
        }
        return contents;
    });
}

/**
 * Visit twice, so that the service worker has stored the shop data
 * @param page - Page
 */
async function storeShopData(page: Page): Promise<void> {
    await openControlled(page);
    // The second visit's data comes through the service worker, which stores it
    await page.reload();
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect.poll(async () => {
        const contents = await cacheContents(page);
        return contents['pvc-data-v1']?.length ?? 0;
    }).toBe(1);
}

/**
 * The version of the shell the service worker precached
 * @param page - Page
 * @returns The version, from the shell cache's name
 */
async function shellVersion(page: Page): Promise<string> {
    const shell = Object.keys(await cacheContents(page)).find(name => name.startsWith('pvc-shell-')) ?? '';
    return shell.replace('pvc-shell-', '');
}

/** What `sw.js` held before a test deployed the next version, to put back after it */
let deployedFrom: string | undefined;

/**
 * The next deploy: same service worker code, a new version, found by an
 * update check. The browser fetches the service worker script itself, past
 * any route, so the file changes on disk; it stays changed, as a deploy
 * does, until the test ends (a check after a reload would otherwise find the
 * old version as the newest)
 * @param page - Page
 * @param version - The version the page runs now
 */
async function deployNextVersion(page: Page, version: string): Promise<void> {
    const original = await readFile(SW_FILE, 'utf8');
    deployedFrom ??= original;
    await writeFile(SW_FILE, original.replaceAll(version, 'nextdeploy'));
    await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
    });
}

/**
 * Put back the version of `sw.js` the build made
 */
async function undeploy(): Promise<void> {
    if (deployedFrom === undefined) { return; }
    await writeFile(SW_FILE, deployedFrom);
    deployedFrom = undefined;
}

/**
 * Take the update the toast offers, and wait for the page to run the new version
 * @param page - Page
 */
async function reloadIntoNextVersion(page: Page): Promise<void> {
    const toast = page.locator('#toast-region .toast');
    await page.evaluate(() => { document.body.dataset['beforeUpdate'] = 'yes'; });
    await toast.getByRole('button', { name: 'Reload' }).click();
    // The page reloads under the new version, whose activation drops the old shell
    await expect(page.locator('body')).not.toHaveAttribute('data-before-update');
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect.poll(async () => Object.keys(await cacheContents(page)).filter(name => name.startsWith('pvc-shell-')))
        .toEqual(['pvc-shell-nextdeploy']);
}

test.describe('Progressive Web App', () => {
    const network: Network = { ...FIRST_VERSION };

    test.beforeEach(async ({ context }) => {
        Object.assign(network, FIRST_VERSION);
        await mockEndpoints(context, network);
    });

    test('links a web app manifest with icons, including a maskable one', async ({ page, request }) => {
        await page.goto('./');
        const href = await page.locator('link[rel="manifest"]').getAttribute('href');
        const manifestResponse = await request.get(new URL(href ?? '', page.url()).href);
        const manifest = await manifestResponse.json() as { start_url: string; display: string; icons: { purpose?: string; src: string }[] };
        expect(manifest.start_url).toBe('/pvc-trades/');
        expect(manifest.display).toBe('standalone');
        expect(manifest.icons.some(icon => icon.purpose === 'maskable')).toBe(true);
        for (const icon of manifest.icons) {
            const iconResponse = await request.get(new URL(icon.src, page.url()).href);
            expect(iconResponse.ok(), icon.src).toBe(true);
        }
    });

    test('registers a service worker that controls the page, also after a reload', async ({ page }) => {
        await openControlled(page);
        await page.reload();
        await expect(page.locator('.trade-row').first()).toBeVisible();
        expect(await page.evaluate(() => globalThis.navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/pvc-trades\/sw\.js$/);
    });

    test('precaches the shell, stores the shop data and never players or tiles', async ({ page }) => {
        await openControlled(page);
        // Live data and tiles go through the service worker untouched
        await page.evaluate(async ({ playersUrl, tileUrl }) => {
            await fetch(playersUrl);
            await new Promise((resolve) => {
                const image = new Image();
                image.addEventListener('load', resolve);
                image.addEventListener('error', resolve);
                image.src = tileUrl;
            });
        }, { playersUrl: PLAYERS_URL, tileUrl: TILE_URL });
        // A refresh through the service worker stores the shop data
        await page.evaluate(async () => { await globalThis.refreshShopData(); });

        await expect.poll(async () => Object.keys(await cacheContents(page))).toContain('pvc-data-v1');
        const contents = await cacheContents(page);
        const shell = Object.entries(contents).find(([name]) => name.startsWith('pvc-shell-'))?.[1] ?? [];
        expect(shell).toEqual(expect.arrayContaining([
            expect.stringMatching(/\/pvc-trades\/index\.html$/),
            expect.stringMatching(/\/pvc-trades\/assets\/index-[\w-]+\.js$/),
            expect.stringMatching(/\/pvc-trades\/config\.json$/),
            expect.stringMatching(/\/pvc-trades\/manifest\.webmanifest$/),
        ]));
        expect(contents['pvc-data-v1']).toEqual([expect.stringMatching(/\/pvc-trades\/shop-data$/)]);
        const all = Object.values(contents).flat();
        expect(all.filter(url => /pvc-players|\/tiles\/|data\.json|sw\.js/.test(url))).toEqual([]);
    });

    test('opens offline with the last shop data and says how old it is', async ({ page, context }) => {
        await storeShopData(page);

        network.offline = true;
        await context.setOffline(true);
        await page.reload();
        await expect(page.locator('.trade-row')).toHaveCount(2);
        const freshness = page.locator('#data-freshness');
        await expect(freshness).toHaveText(/^Offline · shop data from \d{1,2}:\d{2}/);
        await expect(freshness).toHaveClass(/\boffline\b/);

        // Back online, the next refresh brings fresh data
        network.offline = false;
        await context.setOffline(false);
        await page.evaluate(() => { globalThis.dispatchEvent(new Event('online')); });
        await expect(freshness).toHaveText(/^Shop data updated/);
        await expect(freshness).not.toHaveClass(/\boffline\b/);
    });

    test('opens a cart link with the current trades, not with the stored copy', async ({ page }) => {
        await storeShopData(page);
        const key = await page.locator('.add-to-cart-btn[data-trade-key*="Diamond"]').first().getAttribute('data-trade-key');
        const link = await encodeShare({ i: [[key ?? '', 1]] });

        // The stored copy has 10 diamonds in stock; the refresh that follows has 3
        startWithStoredCopy(network);
        await page.goto('about:blank');
        await page.goto(`./#cart=${link ?? ''}`);
        await page.locator('#cart-import-dialog').getByRole('button', { name: 'Import' }).click();

        await expect.poll(() => page.evaluate((cartKey) => {
            const cart = JSON.parse(localStorage.getItem(cartKey) ?? '[]') as { trade: { stock: number } }[];
            return cart.map(item => item.trade.stock);
        }, STORAGE_KEYS.CART)).toEqual([3]);
    });

    test('suggests no cheaper cart from the stored copy, only from current data', async ({ page }) => {
        // The stored copy has a cheaper diamond seller; the current data no longer has it
        network.data = { data: [diamondShop(100, 8), diamondShop(400, 4)] };
        await storeShopData(page);
        const dear = page.locator('.add-to-cart-btn[data-trade-key^="100,"]');
        await dear.click();
        await dear.click();
        await expect(dear).toHaveAttribute('data-qty', '2');

        await page.addInitScript(() => {
            new MutationObserver(() => {
                if (document.querySelector('.cheaper-cart-summary')) { Reflect.set(globalThis, '__sawCheaperCart', true); }
            }).observe(document, { childList: true, subtree: true });
        });
        startWithStoredCopy(network);
        network.data = { data: [diamondShop(100, 8)] };
        await page.goto('about:blank');
        await page.goto('./');
        // The cart opens on the stored copy, before the refresh brings the current data
        await expect(page.locator('.trade-row')).toHaveCount(2);
        await page.locator('#open-cart').click();
        await expect(page.locator('.trade-row')).toHaveCount(1);

        await expect(page.locator('#cheaper-cart')).toBeAttached();
        await expect(page.locator('#cheaper-cart')).toBeHidden();
        expect(await page.evaluate(() => Reflect.get(globalThis, '__sawCheaperCart') === true)).toBe(false);
    });

    test('loads from the network when the stored copy cannot be read', async ({ page }) => {
        await storeShopData(page);
        await page.evaluate(async (header) => {
            const cache = await caches.open('pvc-data-v1');
            const [key] = await cache.keys();
            if (key) { await cache.put(key, new Response('{"data": broken', { headers: { [header]: String(Date.now()) } })); }
        }, PWA_STORED_AT_HEADER);

        // The first request gets the broken copy; the app then asks the network
        network.failures = 1;
        await page.reload();
        await expect(page.locator('.trade-row')).toHaveCount(2);
        await expect(page.locator('.retry-load-btn')).toHaveCount(0);
    });

    test.describe('new versions', () => {
        // They change sw.js on disk: one at a time
        test.describe.configure({ mode: 'default' });

        test.afterEach(async () => { await undeploy(); });

        test('offers a reload when a new version is installed, and switches to it', async ({ page }) => {
            await openControlled(page);
            const version = await shellVersion(page);
            expect(version).not.toBe('');

            await deployNextVersion(page, version);
            await expect(page.locator('#toast-region .toast')).toHaveText(/A new version is available/);
            await reloadIntoNextVersion(page);
        });

        test('starts offline from the stored copy, then offers the new version once back online', async ({ page, context }) => {
            await storeShopData(page);
            const version = await shellVersion(page);

            network.offline = true;
            await context.setOffline(true);
            await page.reload();
            await expect(page.locator('.trade-row')).toHaveCount(2);
            await expect(page.locator('#data-freshness')).toHaveText(/^Offline · shop data from \d{1,2}:\d{2}/);
            await expect(page.locator('#toast-region .toast')).toHaveCount(0);

            // Back online, a new deploy is waiting; its version brings the next shop data too
            Object.assign(network, { offline: false, data: SHOP_DATA_V2, etag: '"shops-v2"' });
            await context.setOffline(false);
            await deployNextVersion(page, version);
            await expect(page.locator('#toast-region .toast')).toHaveText(/A new version is available/);
            await reloadIntoNextVersion(page);
            await expect(page.locator('.trade-row')).toHaveCount(3);
            await expect(page.locator('#data-freshness')).not.toHaveClass(/\boffline\b/);
        });

        test('offers a version that was installed but not taken again on the next visit', async ({ page }) => {
            await openControlled(page);
            await deployNextVersion(page, await shellVersion(page));
            await expect(page.locator('#toast-region .toast')).toHaveText(/A new version is available/);

            // Not taken: the old version still runs the next visit, and offers the waiting one at once
            await page.reload();
            await expect(page.locator('.trade-row').first()).toBeVisible();
            await expect(page.locator('#toast-region .toast')).toHaveText(/A new version is available/);
            expect(Object.keys(await cacheContents(page)).filter(name => name.startsWith('pvc-shell-'))).toContain('pvc-shell-nextdeploy');
            await reloadIntoNextVersion(page);
        });
    });
});
