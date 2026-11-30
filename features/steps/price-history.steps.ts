/**
 * Step definitions for the price history in the trade details (ADR-029)
 */
import { expect, type Page } from '@playwright/test';

import { HISTORY_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const HISTORY_SLOT = '#trade-details-dialog .trade-detail-history';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const DAY = 86_400;

/** History requests the page made, per page */
const historyRequests = new WeakMap<Page, URL[]>();

/**
 * Answer the history Worker and record the requests
 * @param page - Page
 * @param status - HTTP status
 * @param body - JSON body
 */
async function mockHistory(page: Page, status: number, body: unknown): Promise<void> {
    const requests: URL[] = [];
    historyRequests.set(page, requests);
    await page.route(HISTORY_ROUTE_PATTERN, route => {
        requests.push(new URL(route.request().url()));
        return route.fulfill({ status, headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(body) });
    });
}

Given('the app is loaded with price history enabled', async ({ page }) => {
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given('the history service reports a price that fell 12 % this week', async ({ page }) => {
    const now = Math.floor(Date.now() / 1000 / 3600) * 3600;
    await mockHistory(page, 200, {
        item: 'diamond sword [sharpness 5, unbreaking 3]',
        currency: 'diamond',
        from: now - 30 * DAY,
        to: now,
        points: [
            [now - 40 * DAY, 15, 14, 4, 3],
            [now - 3 * DAY, 14, 13, 5, 3],
            [now - 3600, 13.2, 12, 5, 3],
        ],
    });
});

Given('the history service has no data', async ({ page }) => {
    await mockHistory(page, 200, { points: [] });
});

Given('the history service is down', async ({ page }) => {
    await mockHistory(page, 503, { error: 'History unavailable' });
});

When('I open the details of the enchanted diamond sword', async ({ page }) => {
    const row = page.locator('.trade-row').filter({ hasText: /diamond sword/i }).first();
    await row.locator('.result-name .info-icon').click();
});

Then('the trade details show a price chart', async ({ page }) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot).toBeVisible();
    await expect(slot.locator('svg.trade-detail-sparkline path.sparkline-median')).toHaveAttribute('d', /^M/);
    const reference = slot.locator('svg.trade-detail-sparkline line.sparkline-reference');
    await expect(reference).toHaveCount(1);
    // A real SVG line (an HTML-parsed <line> would not be drawn)
    expect(await reference.evaluate(element => element instanceof SVGLineElement)).toBe(true);
});

Then('the price trend reads {string} going down', async ({ page }, text: string) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot.locator('.trade-detail-history-trend.trend-down')).toContainText(text);
    // The chart's text alternative says the same in words
    await expect(slot.locator('svg.trade-detail-sparkline')).toHaveAttribute('aria-label', new RegExp(`down ${text}`));
    await expect(slot.locator('svg.trade-detail-sparkline')).toHaveAttribute('role', 'img');
});

Then('the price history was requested for the diamond sword in diamond', async ({ page }) => {
    await expect.poll(() => historyRequests.get(page)?.length ?? 0).toBeGreaterThan(0);
    const url = historyRequests.get(page)?.[0];
    expect(url?.pathname).toBe('/history');
    expect(url?.searchParams.get('item')).toMatch(/^diamond sword/);
    expect(url?.searchParams.get('currency')).toBe('diamond');
    expect(url?.searchParams.get('days')).toBe('30');
});

Then('the trade details show no price history', async ({ page }) => {
    await expect.poll(() => historyRequests.get(page)?.length ?? 0).toBeGreaterThan(0);
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot).toHaveCount(1);
    await expect(slot).toBeHidden();
    await expect(slot.locator('svg')).toHaveCount(0);
});
