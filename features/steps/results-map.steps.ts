/**
 * Step definitions for the results map (ADR-041). Nobody is online: the
 * player list is mocked empty, so the map never reaches the real Worker.
 */
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Then, When } from './fixtures';

const RESULTS_ROW = '#map-shop-info .map-shop-results li:not(.map-result-more)';

When('I open the results map', async ({ page }) => {
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ players: [] }),
    }));
    // An open field menu would catch the click (its backdrop only closes it)
    if (await page.locator('#searchWant-suggestions').isVisible()) { await page.keyboard.press('Escape'); }
    await page.locator('#open-results-map').click();
    await expect(page.locator('#map-dialog')).toBeVisible();
    // The map appears once Leaflet has loaded
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
});

Then('the results map says {string}', async ({ page }, text: string) => {
    await expect(page.locator('#map-coords')).toHaveText(text);
});

Then(/^the results map shows (\d+) shop dots?$/, async ({ page }, count: string) => {
    await expect(page.locator('#map-container .shop-dot-marker')).toHaveCount(Number(count));
});

Then('the results map offers no other world', async ({ page }) => {
    await expect(page.locator('#map-world-toggle')).toBeHidden();
});

Then('the results map draws the Nearby circle', async ({ page }) => {
    await expect(page.locator('#map-container path.results-map-radius')).toHaveCount(1);
    await expect(page.locator('#map-container .results-map-origin')).toHaveCount(1);
});

When('I switch the results map to {string}', async ({ page }, label: string) => {
    const map = await page.evaluateHandle(() => (globalThis as unknown as { __leafletMap?: unknown }).__leafletMap);
    await page.locator('#map-world-toggle', { hasText: label }).click();
    // A new map session starts for the other world
    await expect.poll(() => page.evaluate(previous => {
        const current = (globalThis as unknown as { __leafletMap?: unknown }).__leafletMap;
        return current !== undefined && current !== previous;
    }, map)).toBe(true);
});

Then('the results map lists {int} matching trades', async ({ page }, count: number) => {
    await expect(page.locator(RESULTS_ROW)).toHaveCount(count);
});

When('I add the first listed trade to the cart', async ({ page }) => {
    const add = page.locator(`${RESULTS_ROW} .map-result-add`).first();
    await add.click();
    await expect(add).toHaveClass(/in-cart/);
});
