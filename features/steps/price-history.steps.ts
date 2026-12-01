/**
 * Step definitions for the price history in the trade details (ADR-029)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { HISTORY_ROUTE_PATTERN, HISTORY_TRENDS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
const HISTORY_SLOT = '#trade-details-dialog .trade-detail-history';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const DAY = 86_400;

/** History requests the page made, per page */
const historyRequests = new WeakMap<Page, URL[]>();

/** Trends requests the page made, per page */
const trendsRequests = new WeakMap<Page, URL[]>();

/** Releases a held history answer, per page (see "answers slowly") */
const releaseHistory = new WeakMap<Page, () => void>();

/** Height of the trade details dialog while the history loaded, per page */
const loadingHeights = new WeakMap<Page, number>();

/**
 * Answer the history Worker and record the requests
 * @param page - Page
 * @param status - HTTP status
 * @param body - JSON body
 * @param hold - The answer waits for this
 */
async function mockHistory(page: Page, status: number, body: unknown, hold: Promise<void> = Promise.resolve()): Promise<void> {
    const requests: URL[] = [];
    historyRequests.set(page, requests);
    await page.route(HISTORY_ROUTE_PATTERN, async route => {
        const url = new URL(route.request().url());
        // The trends of all pairs have their own mock
        if (url.pathname === '/trends') { return route.fallback(); }
        requests.push(url);
        await hold;
        await route.fulfill({ status, headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(body) });
    });
}

/**
 * Answer the trends of all pairs, then load the app again so it fetches them
 * @param page - Page
 * @param status - HTTP status
 * @param body - JSON body
 */
async function mockTrendsAndReload(page: Page, status: number, body: unknown): Promise<void> {
    const requests: URL[] = [];
    trendsRequests.set(page, requests);
    await page.route(HISTORY_TRENDS_ROUTE_PATTERN, async route => {
        requests.push(new URL(route.request().url()));
        await route.fulfill({ status, headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.reload();
    await expect(page.locator('.trade-row').first()).toBeVisible();
}

/** A history whose median fell from 15 to 13.2 diamonds in the last week */
function fallingHistory(): unknown {
    const now = Math.floor(Date.now() / 1000 / 3600) * 3600;
    return {
        item: 'diamond sword [sharpness 5, unbreaking 3]',
        currency: 'diamond',
        from: now - 30 * DAY,
        to: now,
        points: [
            [now - 40 * DAY, 15, 14, 4, 3],
            [now - 3 * DAY, 14, 13, 5, 3],
            [now - 3600, 13.2, 12, 5, 3],
        ],
    };
}

Given('the app is loaded with price history enabled', async ({ page }) => {
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given('the history service reports a price that fell 12 % this week', async ({ page }) => {
    await mockHistory(page, 200, fallingHistory());
});

Given('the history service answers slowly with a price that fell 12 % this week', async ({ page }) => {
    const hold = new Promise<void>(resolve => { releaseHistory.set(page, resolve); });
    await mockHistory(page, 200, fallingHistory(), hold);
});

When('the history service answers', async ({ page }) => {
    releaseHistory.get(page)?.();
});

Then('space for the price history is reserved while it loads', async ({ page }) => {
    await expect.poll(() => historyRequests.get(page)?.length ?? 0).toBeGreaterThan(0);
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot).toBeVisible();
    await expect(slot).toHaveAttribute('aria-busy', 'true');
    const box = await page.locator('#trade-details-dialog').boundingBox();
    loadingHeights.set(page, box?.height ?? 0);
});

Then('the trade details dialog kept its height', async ({ page }) => {
    await expect(page.locator(HISTORY_SLOT)).not.toHaveAttribute('aria-busy', 'true');
    const box = await page.locator('#trade-details-dialog').boundingBox();
    expect(Math.abs((box?.height ?? 0) - (loadingHeights.get(page) ?? 0))).toBeLessThanOrEqual(1);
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

/** Trend arrows in the trade rows */
const TREND_ICON = '.result-name .trend-icon';

function swordRow(page: Page): Locator {
    return page.locator('.trade-row').filter({ hasText: /diamond sword/i }).first();
}

Given('the price trends report that the diamond sword fell 12 % this week', async ({ page }) => {
    await mockTrendsAndReload(page, 200, { to: 0, trends: { 'diamond sword [sharpness 5, unbreaking 3]|diamond': -12 } });
});

Given('the price trends are unavailable', async ({ page }) => {
    await mockTrendsAndReload(page, 503, { error: 'History unavailable' });
});

Then('the diamond sword row shows a falling price trend', async ({ page }) => {
    const arrow = swordRow(page).locator(TREND_ICON);
    await expect(arrow).toHaveText('▼');
    await expect(arrow).toHaveClass(/trend-down/);
    await expect(arrow).toHaveAccessibleName('Price down 12 % in 7 days – show price history');
    // Only pairs with a trend get an arrow
    await expect(page.locator(TREND_ICON)).toHaveCount(1);
});

When('I click the trend arrow of the diamond sword', async ({ page }) => {
    await swordRow(page).locator(TREND_ICON).click();
});

Then('the map dialog is not opened', async ({ page }) => {
    await expect(page.locator('#map-dialog')).toBeHidden();
});

Then('no trade row shows a trend arrow', async ({ page }) => {
    await expect.poll(() => trendsRequests.get(page)?.length ?? 0).toBeGreaterThan(0);
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator(TREND_ICON)).toHaveCount(0);
});
