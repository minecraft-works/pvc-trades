/**
 * Step definitions for code loaded on demand that fails to load (ADR-021):
 * the user is told with a toast, and the next use tries again
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { Given, Then, When } from './fixtures';

/**
 * The chunks that can be made to fail, by what they hold: the dev server's
 * `.ts` module, or the build's `<name>-<hash>.js`
 */
const CHUNKS: Readonly<Record<string, RegExp>> = {
    'the Flips dialog': /\/exchange-rates-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the bulk planner': /\/bulk-trade-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the Map Art page': /\/map-art-page(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
};

/** The chunks each page fails to load, until the connection is back */
const failing = new WeakMap<Page, RegExp[]>();

Given('the code of {string} fails to load', async ({ page }, what: string) => {
    const chunk = CHUNKS[what];
    if (!chunk) { throw new Error(`No chunk known for ${what}`); }
    // Before the first load, so a prefetch after the data load fails as well
    await page.route(chunk, route => route.abort('internetdisconnected'));
    failing.set(page, [...(failing.get(page) ?? []), chunk]);
});

When('the connection is back', async ({ page }) => {
    for (const chunk of failing.get(page) ?? []) { await page.unroute(chunk); }
    failing.delete(page);
});

When('I try to open the Flips dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Flips: buy low, sell high' }).click();
});

Then('the Flips dialog should not be open', async ({ page }) => {
    await expect(page.locator('#flips-dialog')).toBeHidden();
});
