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
        // The trends of all pairs, the new trades and the map art have their own mocks
        if (url.pathname === '/trends' || url.pathname === '/new-trades' || url.pathname.startsWith('/map-art')) { return route.fallback(); }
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

/** The latest snapshot: the current hour, unix seconds */
function currentSnapshot(): number {
    return Math.floor(Date.now() / 1000 / 3600) * 3600;
}

/**
 * The trends of the current snapshot
 * @param trends - Change in percent per pair key
 * @returns `/trends` answer
 */
function trendsAnswer(trends: Record<string, number>): unknown {
    const to = currentSnapshot();
    return { from: to - 3600, to, trends };
}

/** A history whose cheapest price fell from 15 to 13.2 diamonds in the last week, and from 14 in the last day */
function fallingHistory(): unknown {
    const now = currentSnapshot();
    return {
        item: 'diamond sword [sharpness 5, unbreaking 3]',
        currency: 'diamond',
        from: now - 30 * DAY,
        to: now,
        points: [
            [now - 40 * DAY, 16, 15, 4, 3],
            [now - 3 * DAY, 15, 14, 5, 3],
            [now - 3600, 14, 13.2, 5, 3],
        ],
    };
}

Given('the app is loaded with price history enabled', async ({ page }) => {
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    // No pair moved, unless a scenario says otherwise (a later route wins)
    await page.route(HISTORY_TRENDS_ROUTE_PATTERN, route => route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(trendsAnswer({})) }));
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

Then('the price changes read {string} and {string} going down', async ({ page }, day: string, week: string) => {
    const slot = page.locator(HISTORY_SLOT);
    const changes = slot.locator('.trade-detail-history-changes .trade-detail-history-trend.trend-down');
    await expect(changes).toHaveText([new RegExp(day), new RegExp(week)]);
    // The chart's text alternative says the same in words
    const chart = slot.locator('svg.trade-detail-sparkline');
    await expect(chart).toHaveAttribute('aria-label', new RegExp(`down ${day}, down ${week}`));
    await expect(chart).toHaveAttribute('role', 'img');
});

Then('the price heading reads {string} going down', async ({ page }, text: string) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot.locator('.trade-detail-history-heading > .trade-detail-history-trend.trend-down')).toContainText(text);
    await expect(slot.locator('svg.trade-detail-sparkline')).toHaveAttribute('aria-label', new RegExp(`down ${text}`));
});

Then('the price heading shows no change over the last hour', async ({ page }) => {
    const heading = page.locator(`${HISTORY_SLOT} .trade-detail-history-heading`);
    await expect(heading).toBeVisible();
    await expect(heading).not.toContainText('1 hour');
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

function emeraldRow(page: Page): Locator {
    return page.locator('.trade-row').filter({ has: page.locator('.result-name .name-text', { hasText: /^Emerald$/ }) }).first();
}

/**
 * Check a row's trend arrow
 * @param row - Trade row
 * @param expected - Text, direction and percentage
 * @param expected.text - Text shown, e.g. "▼12%"
 * @param expected.direction - Up or down
 * @param expected.percent - Whole percentage
 */
async function expectTrendArrow(row: Locator, expected: { text: string; direction: 'up' | 'down'; percent: number }): Promise<void> {
    const arrow = row.locator(TREND_ICON);
    await expect(arrow).toHaveText(expected.text);
    await expect(arrow).toHaveClass(new RegExp(`trend-${expected.direction}`));
    await expect(arrow).toHaveAccessibleName(`Cheapest price ${expected.direction} ${String(expected.percent)} % in the last hour – show price history`);
}

Given('the price trends report that the diamond sword fell 12 % in the last hour', async ({ page }) => {
    await mockTrendsAndReload(page, 200, trendsAnswer({ 'diamond sword [sharpness 5, unbreaking 3]|diamond': -12.3 }));
});

Given('the price trends report that only the emerald rose 4 % in the last hour', async ({ page }) => {
    await mockTrendsAndReload(page, 200, trendsAnswer({ 'emerald|diamond': 4.2 }));
});

Given('the price trends are unavailable', async ({ page }) => {
    await mockTrendsAndReload(page, 503, { error: 'History unavailable' });
});

Then('the diamond sword row shows {string} falling {int} % in the last hour', async ({ page }, text: string, percent: number) => {
    await expectTrendArrow(swordRow(page), { text, percent, direction: 'down' });
    // Only pairs that moved get an arrow
    await expect(page.locator(TREND_ICON)).toHaveCount(1);
});

Then('the emerald row shows {string} rising {int} % in the last hour', async ({ page }, text: string, percent: number) => {
    await expectTrendArrow(emeraldRow(page), { text, percent, direction: 'up' });
});

Then('the diamond sword row shows no trend arrow', async ({ page }) => {
    await expect(swordRow(page)).toBeVisible();
    await expect(swordRow(page).locator(TREND_ICON)).toHaveCount(0);
});

When('I click the trend arrow of the diamond sword', async ({ page }) => {
    await swordRow(page).locator(TREND_ICON).click();
});

When('I click the trend arrow of the emerald', async ({ page }) => {
    await emeraldRow(page).locator(TREND_ICON).click();
});

/**
 * The lines drawn by borders inside the trade details content
 * @param page - Page
 * @returns Number of rendered elements with a top or bottom border
 */
async function dividerCount(page: Page): Promise<number> {
    return page.locator('#trade-details-dialog .trade-details-content').evaluate(content => [...content.querySelectorAll('*')].filter((element) => {
        if (element.getClientRects().length === 0) { return false; }
        const style = getComputedStyle(element);
        const top = Number.parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none';
        const bottom = Number.parseFloat(style.borderBottomWidth) > 0 && style.borderBottomStyle !== 'none';
        return top || bottom;
    }).length);
}

Then('the price history has a single divider above it', async ({ page }) => {
    await expect(page.locator(`${HISTORY_SLOT} svg.trade-detail-sparkline`)).toBeVisible();
    expect(await dividerCount(page)).toBe(1);
    await expect(page.locator(HISTORY_SLOT)).toHaveCSS('border-top-style', 'solid');
});

Then('the trade details show no divider', async ({ page }) => {
    await expect(page.locator(HISTORY_SLOT)).toBeHidden();
    expect(await dividerCount(page)).toBe(0);
});

Then('the map dialog is not opened', async ({ page }) => {
    await expect(page.locator('#map-dialog')).toBeHidden();
});

Then('no trade row shows a trend arrow', async ({ page }) => {
    await expect.poll(() => trendsRequests.get(page)?.length ?? 0).toBeGreaterThan(0);
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator(TREND_ICON)).toHaveCount(0);
});

Then('the price chart shows Y-axis and X-axis ticks', async ({ page }) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot.locator('.sparkline-y-tick').first()).toBeVisible();
    expect(await slot.locator('.sparkline-y-tick').count()).toBeGreaterThanOrEqual(2);
    expect(await slot.locator('.sparkline-x-tick').count()).toBeGreaterThanOrEqual(2);
    expect(await slot.locator('svg.trade-detail-sparkline line.sparkline-grid').count()).toBeGreaterThanOrEqual(2);
});

When('I hover near the left side of the price chart', async ({ page }) => {
    const plot = page.locator(`${HISTORY_SLOT} .sparkline-plot`);
    await expect(plot).toBeVisible();
    const box = await plot.boundingBox();
    expect(box).not.toBeNull();
    if (!box) { return; }
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
});

When('I move the pointer off the price chart', async ({ page }) => {
    await page.mouse.move(0, 0);
});

When('I focus the price chart and press ArrowLeft', async ({ page }) => {
    const plot = page.locator(`${HISTORY_SLOT} .sparkline-plot`);
    await expect(plot).toBeVisible();
    await plot.focus();
    await page.keyboard.press('ArrowLeft');
});

When('I press Escape on the price chart', async ({ page }) => {
    await page.keyboard.press('Escape');
});

When('I tap the left side of the price chart', async ({ page }) => {
    const plot = page.locator(`${HISTORY_SLOT} .sparkline-plot`);
    await expect(plot).toBeVisible();
    const box = await plot.boundingBox();
    expect(box).not.toBeNull();
    if (!box) { return; }
    await plot.dispatchEvent('pointerdown', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: box.x + box.width * 0.2,
        clientY: box.y + box.height / 2,
        buttons: 1,
    });
});

Then('the price chart shows a sampled market price of {string}', async ({ page }, price: string) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot.locator('.sparkline-crosshair')).toBeVisible();
    await expect(slot.locator('.sparkline-dot')).toBeVisible();
    await expect(slot.locator('.trade-detail-history-range.is-sampling')).toContainText(`Market ${price}`);
});

Then('the price chart shows the summary range again', async ({ page }) => {
    const slot = page.locator(HISTORY_SLOT);
    await expect(slot.locator('.sparkline-crosshair')).toHaveCount(0);
    await expect(slot.locator('.trade-detail-history-range.is-sampling')).toHaveCount(0);
    await expect(slot.locator('.trade-detail-history-range').first()).toContainText('Low ');
});
