/**
 * Helpers for the real-user monitoring tests: a page that reports, an error
 * that is reported, and leaving the page. Beacons are collected by the
 * `telemetryBeacons` fixture (see mockDefaultEndpoints).
 * @module tests/helpers/telemetry
 */

import type { Page } from '@playwright/test';

import { mockShopData, waitForTrades } from './app.js';
import { mockConfigRoute } from './test-config.js';

/** `telemetryUrl` of the test config: the host the default telemetry mock answers */
export const TELEMETRY_URL = 'https://pvc-telemetry.minecraft-works.workers.dev/';

/** The localStorage key and value that turn reports off (STORAGE_KEYS.TELEMETRY) */
export const OPT_OUT = { key: 'shop-trades-telemetry', value: 'off' };

/** The reporter chunk: `src/telemetry/rum.ts` on the dev server, `assets/rum-<hash>.js` in a build */
const REPORTER_CHUNK = /\/rum[.-][^/]*$/;

/** Shop data with one trade, enough for the app to start */
const SHOP_DATA = {
    data: [{
        location: '0.0, 64.0, 0.0',
        world: 'world',
        recipes: [{ resultItem: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 16 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 1 }, stock: 10 }],
    }],
};

/**
 * Open the app with a telemetry Worker configured. `Math.random` is fixed, so
 * the view is sampled for vitals (`sampled`) or not.
 * @param page - Page
 * @param options - Whether the view is sampled, and what to run before the app starts
 * @param options.sampled - Report vitals on this view (default: errors only)
 * @param options.beforeLoad - Runs in the page before the app's code
 * @param options.query - Query string to open the app with
 */
export async function openReportingApp(page: Page, options: { sampled?: boolean; beforeLoad?: () => void; query?: string } = {}): Promise<void> {
    await mockShopData(page, SHOP_DATA);
    await mockConfigRoute(page, { telemetryUrl: TELEMETRY_URL });
    await page.addInitScript((random) => { Math.random = () => random; }, options.sampled === true ? 0 : 0.99);
    if (options.beforeLoad) { await page.addInitScript(options.beforeLoad); }
    await page.goto(`./${options.query ?? ''}`);
    await waitForTrades(page);
}

/**
 * Make the page throw an unhandled rejection. If that starts the reporter,
 * wait until its code has loaded.
 * @param page - Page
 * @param message - Message of the error
 * @param reporterLoads - Whether reporting is on, so the reporter's code is requested
 */
export async function failOnPage(page: Page, message: string, reporterLoads = true): Promise<void> {
    // The error must come from a script of the app's own origin, as the reporter drops others
    await page.route('**/boom.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: `Promise.reject(new Error(${JSON.stringify(message)}));`,
    }));
    const loaded = reporterLoads ? page.waitForResponse(response => REPORTER_CHUNK.test(new URL(response.url()).pathname)) : undefined;
    await page.evaluate((url) => import(url), new URL('boom.js', page.url()).href);
    await loaded;
    await page.waitForLoadState('networkidle');
}

/**
 * Hide the page and fire `pagehide`, as a browser does when the visitor leaves
 * @param page
 */
export async function leavePage(page: Page): Promise<void> {
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        globalThis.dispatchEvent(new Event('pagehide'));
    });
}
