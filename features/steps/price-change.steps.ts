/**
 * Step definitions for the price change filter in the Buying menu (ADR-023)
 */
import { expect, type Page } from '@playwright/test';

import { HISTORY_TRENDS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';

const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const WANT = '#searchWant';
const WANT_MENU = '#searchWant-suggestions';
const ROW = '.trade-row';
const RESULT_NAME = '.result-name .name-text';
const TREND_ICON = '.result-name .trend-icon';

/** Rows listed before any filter, per page */
const allRows = new WeakMap<Page, number>();
/** Lets a held /trends answer through, per page */
const trendReleases = new WeakMap<Page, () => void>();

/**
 * The /trends answer of the Background: the diamond sword fell 6 % in 24 hours, the emerald rose 30 % in 7 days
 * @returns Response body
 */
function trendsBody(): string {
    const to = Math.floor(Date.now() / 1000 / 3600) * 3600;
    return JSON.stringify({
        to, from: to - 3600, trends: {},
        windows: { '24h': { 'diamond sword [sharpness 5, unbreaking 3]|diamond': -6.4 }, '7d': { 'emerald|diamond': 30.2 } },
    });
}

Given('the price trends report that the diamond sword fell 6 % in 24 hours and the emerald rose 30 % in 7 days', async ({ page }) => {
    await page.route(HISTORY_TRENDS_ROUTE_PATTERN, route => route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: trendsBody() }));
    await page.reload();
    await expect(page.locator(ROW).first()).toBeVisible();
    allRows.set(page, await page.locator(ROW).count());
});

Given('the price trends are slow to answer', async ({ page }) => {
    const held = new Promise<void>((resolve) => { trendReleases.set(page, resolve); });
    await page.route(HISTORY_TRENDS_ROUTE_PATTERN, async (route) => {
        await held;
        await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: trendsBody() });
    });
});

When('the price trends arrive', ({ page }) => {
    trendReleases.get(page)?.();
});

When('I pick {string} under {string} in the Buying menu', async ({ page }, window: string, heading: string) => {
    await page.locator(WANT).click();
    await page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Price change' }).click();
    const verb = heading.replace('Price ', '');
    await page.locator(`${WANT_MENU} .search-suggestion-action[aria-label^="Only trades whose price ${verb}: ${window},"]`).click();
});

When('I press Backspace in the empty Buying field', async ({ page }) => {
    await page.locator(WANT).focus();
    await page.keyboard.press('Backspace');
});

When('I open the app with {string}', async ({ page }, query: string) => {
    await page.goto(`./${query}`);
    await expect(page.locator('#scope-pills .scope-pill').first()).toBeVisible();
});

When('I remove the price change filter from the hint', async ({ page }) => {
    await page.locator('.no-results-action', { hasText: 'Remove filter' }).click();
});

Then('only diamond sword trades are listed', async ({ page }) => {
    // The arrows arrive with the trends: the filter lists rows once they have
    await expect(page.locator(ROW).first()).toBeVisible();
    const names = await page.locator(`${ROW} ${RESULT_NAME}`).allInnerTexts();
    expect(names.length).toBeGreaterThan(0);
    expect(names.every(name => /diamond sword/i.test(name))).toBe(true);
});

Then('only emerald trades are listed', async ({ page }) => {
    await expect(page.locator(ROW).first()).toBeVisible();
    await expect.poll(() => page.locator(`${ROW} ${RESULT_NAME}`).allInnerTexts()).toEqual(expect.arrayContaining(['Emerald']));
    const names = await page.locator(`${ROW} ${RESULT_NAME}`).allInnerTexts();
    expect(names.every(name => name === 'Emerald')).toBe(true);
});

Then('the {string} pill is shown', async ({ page }, label: string) => {
    await expect(page.locator('#scope-pills [data-pill="price-change"]')).toContainText(label);
});

Then('no pill is shown', async ({ page }) => {
    await expect(page.locator('#scope-pills .scope-pill')).toHaveCount(0);
});

Then('every trade is listed again', async ({ page }) => {
    await expect(page.locator(ROW)).toHaveCount(allRows.get(page) ?? 0);
});

Then('the address has the price change {string}', async ({ page }, value: string) => {
    await expect(page).toHaveURL(new RegExp(`[?&]change=${value}(?:&|$)`));
});

Then('the diamond sword row shows {string} falling {int} % in the last {int} hours', async ({ page }, text: string, percent: number, hours: number) => {
    const row = page.locator(ROW).filter({ has: page.locator(RESULT_NAME, { hasText: /diamond sword/i }) }).first();
    const arrow = row.locator(TREND_ICON);
    await expect(arrow).toHaveText(text);
    await expect(arrow).toHaveAccessibleName(`Price down ${String(percent)} % in the last ${String(hours)} hours – show price history`);
});

Then('the emerald row shows {string} rising {int} % in the last {int} days', async ({ page }, text: string, percent: number, days: number) => {
    const row = page.locator(ROW).filter({ has: page.locator(RESULT_NAME, { hasText: /^Emerald$/ }) }).first();
    const arrow = row.locator(TREND_ICON);
    await expect(arrow).toHaveText(text);
    await expect(arrow).toHaveAccessibleName(`Price up ${String(percent)} % in the last ${String(days)} days – show price history`);
});

Then('no trades are found, with the hint {string}', async ({ page }, hint: string) => {
    await expect(page.locator(ROW)).toHaveCount(0);
    await expect(page.locator('.no-results')).toContainText('No trades found');
    await expect(page.locator('.no-results-hint')).toContainText(hint);
});

Then('the results say {string} without offering to remove the filter', async ({ page }, message: string) => {
    await expect(page.locator('.no-results-hint')).toHaveText(message);
    await expect(page.locator('.no-results-action')).toHaveCount(0);
});
