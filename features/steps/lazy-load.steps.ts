/**
 * Step definitions for code loaded on demand that fails to load (ADR-021):
 * the user is told with a toast, and the next use tries again
 */
import { expect } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { connectionBack, failUntilBack } from './helpers/outage';

/**
 * The chunks that can be made to fail, by what they hold: the dev server's
 * `.ts` module, or the build's `<name>-<hash>.js`
 */
const CHUNKS: Readonly<Record<string, RegExp>> = {
    'the Opportunities dialog': /\/exchange-rates-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the help': /\/help-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the map': /\/maps-lazy(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the bulk planner': /\/bulk-trade-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    // Not its loader's (trade-details-loader), which the page needs to start
    'the item details': /\/trade-details(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the cart\'s removals': /\/cart-undo(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the watchlist': /\/favorites-dialog(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    'the Map Art page': /\/map-art-page(?:\.ts|-[\w-]+\.js)(?:\?|$)/u,
    // Not its loader's chunk (collectables-page-loader-<hash>.js): the tab must come on
    'the Collectables view': /\/collectables-page(?:\.ts|-[\w-]{8}\.js)(?:\?|$)/u,
};

Given('the code of {string} fails to load', async ({ page }, what: string) => {
    const chunk = CHUNKS[what];
    if (!chunk) { throw new Error(`No chunk known for ${what}`); }
    // Before the first load, so a prefetch after the data load fails as well
    await failUntilBack(page, chunk, route => route.abort('internetdisconnected'));
});

When('the connection is back', async ({ page }) => {
    await connectionBack(page);
});

When('I try to open the Opportunities dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
});

Then('the Opportunities dialog should not be open', async ({ page }) => {
    await expect(page.locator('#flips-dialog')).toBeHidden();
});
