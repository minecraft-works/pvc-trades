/**
 * Step definitions for the synced hidden shops (ADR-042) and preferences (the
 * player name and the flip alert) between the laptop (the `page` fixture) and
 * the phone (ADR-045).
 */
import { expect, type Page } from '@playwright/test';

import { Then, When } from './fixtures';
import { openNavigateTab } from './helpers/navigation';
import { deviceOf } from './helpers/sync';

const TRADE_ROW = '.trade-row';
const WANT_MENU = '#searchWant-suggestions';
const PLAYER_NAME = '#player-name-input';
const PLAYER_NAME_KEY = 'shop-trades-nav-player';
const FLIP_BELL = '#flips-dialog .dialog-header button.flips-alert-toggle';

/**
 * Type a player name in the cart's Route tab, as the player does, and close the cart
 * @param page - The device
 * @param name - Name; '' clears it
 */
async function typePlayerName(page: Page, name: string): Promise<void> {
    await openNavigateTab(page);
    await page.locator(PLAYER_NAME).fill(name);
    await page.locator('#close-cart').click();
    await expect(page.locator('#cart-dialog')).toBeHidden();
}

/**
 * Open the Opportunities dialog and press its flip alert bell
 * @param page - The device
 * @param on - Whether the bell should be on after it
 */
async function pressFlipBell(page: Page, on: boolean): Promise<void> {
    await page.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', String(!on));
    await page.locator(FLIP_BELL).click();
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', String(on));
    await page.keyboard.press('Escape');
    await expect(page.locator('#flips-dialog')).toBeHidden();
}

When(/^I hide the shop of the "([^"]+)" trade on my (laptop|phone)$/u, async ({ page, phone }, item: string, device: string) => {
    const target = deviceOf(device, page, phone);
    await target.locator(TRADE_ROW).filter({ has: target.locator('.result-name', { hasText: item }) }).first().click({ button: 'right' });
    await target.locator('.context-menu').getByRole('menuitem', { name: 'Hide this shop' }).click();
    await expect(target.locator('#toast-region .toast', { hasText: 'Hidden:' })).toBeVisible();
});

When(/^I show "([^"]+)" again from the Buying menu on my (laptop|phone)$/u, async ({ page, phone }, label: string, device: string) => {
    const target = deviceOf(device, page, phone);
    await target.locator('#searchWant').click();
    await target.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Hidden shops & owners' }).click();
    await target.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: label }).first().click();
});

When(/^I type "([^"]*)" as my player name on my (laptop|phone)$/u, async ({ page, phone }, name: string, device: string) => {
    await typePlayerName(deviceOf(device, page, phone), name);
});

When(/^I clear my player name on my (laptop|phone)$/u, async ({ page, phone }, device: string) => {
    await typePlayerName(deviceOf(device, page, phone), '');
});

When(/^I turn (on|off) the flip alert on my (laptop|phone)$/u, async ({ page, phone }, state: string, device: string) => {
    await pressFlipBell(deviceOf(device, page, phone), state === 'on');
});

Then(/^my (laptop|phone) should list (\d+) trades, (\d+) of them in the "([^"]+)"$/u, async ({ page, phone }, device: string, total: string, inShop: string, shop: string) => {
    const target = deviceOf(device, page, phone);
    await expect(target.locator(TRADE_ROW)).toHaveCount(Number(total));
    await expect(target.locator(TRADE_ROW).filter({ has: target.locator(`.distance[title*="${shop} by "]`) })).toHaveCount(Number(inShop));
});

Then(/^my (laptop|phone)'s player name should be "([^"]+)"$/u, async ({ page, phone }, device: string, name: string) => {
    const target = deviceOf(device, page, phone);
    await expect.poll(() => target.evaluate(key => localStorage.getItem(key), PLAYER_NAME_KEY)).toBe(name);
    await expect(target.locator(PLAYER_NAME)).toHaveValue(name);
});

Then(/^my (laptop|phone) should have no player name$/u, async ({ page, phone }, device: string) => {
    const target = deviceOf(device, page, phone);
    await expect.poll(() => target.evaluate(key => localStorage.getItem(key) ?? '', PLAYER_NAME_KEY)).toBe('');
    await expect(target.locator(PLAYER_NAME)).toHaveValue('');
});

Then(/^the flip alert should be (on|off) on my (laptop|phone)$/u, async ({ page, phone }, state: string, device: string) => {
    const target = deviceOf(device, page, phone);
    await expect.poll(() => target.evaluate(() => localStorage.getItem('shop-trades-flip-alerts'))).toBe(state === 'on' ? 'on' : null);
    await target.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
    await expect(target.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', String(state === 'on'));
    await target.keyboard.press('Escape');
    await expect(target.locator('#flips-dialog')).toBeHidden();
});
