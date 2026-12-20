/**
 * Route mode step definitions (ADR-050): choosing a dynamic or static route
 * on the Route tab, re-planning it, and where navigation leads.
 */
import { expect, type Page } from '@playwright/test';

import { mockShopData } from '../../tests/helpers/app';
import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { waitForPlayerPosition } from './helpers/navigation';

const SELECTOR_NAV_DIALOG_OPEN = '#nav-dialog[open]';
const SELECTOR_ROUTE_MODE = '#route-mode';

/** Ann's Iron Mine sells iron cheaply, Ben's Smithy pays double for it, and Cid's Bakery lies further along the road */
const FLIP_AND_BAKERY_DATA = {
    data: [
        {
            shopName: 'Iron Mine',
            shopOwner: 'Ann',
            location: '0.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'IRON_INGOT', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 10 }],
        },
        {
            shopName: 'Smithy',
            shopOwner: 'Ben',
            location: '300.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'EMERALD', name: '', amount: 1 }, item1: { type: 'IRON_INGOT', name: '', amount: 8 }, stock: 20 }],
        },
        {
            shopName: 'Bakery',
            shopOwner: 'Cid',
            location: '600.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'BREAD', name: '', amount: 4 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 30 }],
        },
    ],
};

/**
 * Show the cart's Route tab: stopping navigation first (which reopens the cart)
 * @param page
 */
async function showRouteTab(page: Page): Promise<void> {
    if (await page.locator(SELECTOR_NAV_DIALOG_OPEN).isVisible()) {
        await page.locator('#stop-nav').click();
        await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeHidden();
    }
    if (!await page.locator('#cart-dialog[open]').isVisible()) {
        await page.locator('#open-cart').click();
    }
    await page.locator('#tab-navigate').click();
    await expect(page.locator(SELECTOR_ROUTE_MODE)).toBeVisible();
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is loaded with a flip and a bakery past the Smithy', async ({ page, playerMock }) => {
    await setupPlayerApiMock(page, playerMock);
    await setupColoredTileMocks(page);
    await mockShopData(page, FLIP_AND_BAKERY_DATA);
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given('I add the flip to the cart from the Opportunities dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
    await page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' }).click();
    const add = page.locator('.flip-card').first().locator('.flip-add');
    await add.click();
    await expect(add).toHaveText('✓ In cart');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Opportunities' })).toBeHidden();
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I set the route to {word}', async ({ page }, mode: string) => {
    await showRouteTab(page);
    await page.locator(SELECTOR_ROUTE_MODE).getByRole('radio', { name: mode, exact: false }).click();
});

When(String.raw`I navigate as {string} from \({int}, {int})`, async ({ page, playerMock }, name: string, x: number, z: number) => {
    playerMock.setPosition(x, z, 'World', 64);
    await showRouteTab(page);
    await page.locator('#player-name-input').fill(name);
    await page.locator('#start-navigation').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeVisible();
    await waitForPlayerPosition(page, { x, z });
});

When('I stop navigation', async ({ page }) => {
    await page.locator('#stop-nav').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeHidden();
});

When('I re-plan the route', async ({ page }) => {
    await showRouteTab(page);
    await page.locator('.route-replan').click();
});

When('I press {string} on the route\'s mode', async ({ page }, key: string) => {
    await showRouteTab(page);
    await page.locator(SELECTOR_ROUTE_MODE).getByRole('radio', { checked: true }).press(key);
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the navigation should lead to the {string} trade', async ({ page }, item: string) => {
    // The next stop: what to hand over and get there, and how far it is
    await expect(page.locator('#nav-dialog-distance')).toContainText(item);
});

Then('the Route tab lists {string} first', async ({ page }, item: string) => {
    await showRouteTab(page);
    await expect(page.locator('#nav-timeline .timeline-stop .stop-text').first()).toContainText(item);
});

Then('the route should be {word}', async ({ page }, mode: string) => {
    await showRouteTab(page);
    await expect(page.locator(SELECTOR_ROUTE_MODE).getByRole('radio', { checked: true })).toHaveText(new RegExp(mode, 'iu'));
});

Then('the Route tab says stops {int} to {int} come first, in trade order', async ({ page }, first: number, last: number) => {
    await showRouteTab(page);
    await expect(page.locator('#route-order')).toContainText(`Stops ${String(first)}\u2013${String(last)} come first, in trade order.`);
});
