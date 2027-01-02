/**
 * Route display and timeline step definitions
 */
import { expect, type Page } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { Given, Then,When } from './fixtures';
import { cartLineCount } from './helpers/bought';
import { startNavigation } from './helpers/navigation';

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('I have {int} items from different shops in my cart', async ({ page }, count: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const rows = page.locator('.trade-row');
    const available = await rows.count();
    
    for (let index = 0; index < Math.min(count, available); index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
});

Given('I add a trade for {string} quantity {int} to my cart', async ({ page }, item: string, quantity: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    // Find the specific trade by looking at the result-name column
    // For "5 Diamond", look for rows where Diamond is in the result column (not cost)
    const rows = page.locator('.trade-row');
    const count = await rows.count();
    
    // Find the row where result-name contains the item and result-amt matches quantity
    for (let index = 0; index < count; index++) {
        const row = rows.nth(index);
        const resultName = await row.locator('.result-name').textContent();
        const resultAmt = await row.locator('.result-amt').textContent();
        
        if (resultName && resultName.toLowerCase().includes(item.toLowerCase()) && 
            resultAmt && Number.parseInt(resultAmt) === quantity) {
            await row.locator('.add-to-cart-btn').click();
            return;
        }
    }
    
    // Fallback: find any row with matching result item
    for (let index = 0; index < count; index++) {
        const row = rows.nth(index);
        const resultName = await row.locator('.result-name').textContent();
        if (resultName?.toLowerCase().includes(item.toLowerCase())) {
            await row.locator('.add-to-cart-btn').click();
            return;
        }
    }
});

/** The mock shops (tests/helpers/data-refresh-mocks.ts) by their coordinates: the start of their trades' keys (x,y,z) */
const SHOPS_AT: Readonly<Record<string, string>> = {
    'overworld 100,200': '100,64,200,',
    'overworld 800,400': '800,64,400,',
    'nether 100,50': '100,64,50,',
    'nether -683,-101': '-683,80,-101,',
};

/**
 * Put the trade of the mock shop at a place in the cart
 * @param page - Page
 * @param place - World and coordinates, as in {@link SHOPS_AT}
 */
async function addShopAt(page: Page, place: string): Promise<void> {
    const keyStart = SHOPS_AT[place];
    if (keyStart === undefined) { throw new Error(`No mock shop at ${place}: add it to SHOPS_AT`); }
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    await page.locator(`.add-to-cart-btn[data-trade-key^="${keyStart}"]`).click();
}

Given(String.raw`I add an overworld shop at \({int}, {int}) to my cart`, async ({ page }, x: number, z: number) => {
    await addShopAt(page, `overworld ${String(x)},${String(z)}`);
});

Given(String.raw`I add a nether shop at \({int}, {int}) to my cart`, async ({ page }, x: number, z: number) => {
    await addShopAt(page, `nether ${String(x)},${String(z)}`);
});

Given('I have {int} items in my cart', async ({ page }, count: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const rows = page.locator('.trade-row');
    for (let index = 0; index < Math.min(count, await rows.count()); index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I open the navigate tab', async ({ page }) => {
    // Check if cart dialog is already open
    const cartDialog = page.locator('#cart-dialog[open]');
    if (!(await cartDialog.isVisible())) {
        await page.locator('#open-cart').click();
        await page.waitForSelector('#cart-dialog', { state: 'visible' });
    }
    await page.locator('#tab-navigate').click();
});

When('I take the {string} line out of the cart', async ({ page }, shop: string) => {
    if (!(await page.locator('#cart-dialog[open]').isVisible())) {
        await page.locator('#open-cart').click();
        await expect(page.locator('#cart-dialog')).toBeVisible();
    }
    await page.locator('#tab-cart').click();
    const line = page.locator('.cart-item').filter({ hasText: shop });
    await expect(line).toHaveCount(1);
    await line.locator('.qty-minus').click();
});

When('I remove the middle item', async ({ page }) => {
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
    const removeButton = page.locator('.cart-item .qty-minus').nth(1);
    await removeButton.click();
});

When('I decrease one item\'s quantity to zero', async ({ page }) => {
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
    const minusButton = page.locator('.cart-item .qty-minus').first();
    await minusButton.click();
});

When('I close and reopen the cart', async ({ page }) => {
    await page.locator('#close-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'hidden' });
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
});

When('I buy the first stop by its dot', async ({ page }) => {
    const stops = page.locator('#nav-timeline .timeline-stop');
    await expect(stops.first()).toBeVisible();
    const before = await stops.count();
    await page.locator('#nav-timeline .timeline-dot').first().click();
    await expect(stops).toHaveCount(before - 1);
});

When('I copy the route as {string}', async ({ page }, caption: string) => {
    await page.locator('.route-copy').getByRole('button', { name: caption }).click();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('I should see {int} stops in the timeline', async ({ page }, count: number) => {
    const stops = page.locator('.timeline-stop');
    await expect(stops).toHaveCount(count, { timeout: 5000 });
});

Then(/^the timeline's stops should be ((?:"[^"]+"(?:, )?)+)$/u, async ({ page }, list: string) => {
    const shops = [...list.matchAll(/"([^"]+)"/gu)].map(match => match[1] ?? '');
    await expect(page.locator('#nav-timeline .timeline-stop .stop-shop')).toHaveText(shops);
});

Then('the timeline should show {string}', async ({ page }, text: string) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toContainText(text);
});

Then('I should see overworld coords {string}', async ({ page }, coords: string) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toContainText(coords);
});

Then('I should see nether equivalent {string}', async ({ page }, coords: string) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toContainText(coords);
});

Then('I should see nether coords {string}', async ({ page }, coords: string) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toContainText(coords);
});

Then('I should see overworld equivalent {string}', async ({ page }, coords: string) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toContainText(coords);
});

Then('the route distance should be {int} blocks, {int} through the nether', async ({ page }, overworld: number, nether: number) => {
    const digits = (selector: string) => async (): Promise<string> =>
        (await page.locator(`#nav-distance ${selector}`).textContent() ?? '').replaceAll(/\D/gu, '');
    await expect.poll(digits('.dist-ow')).toBe(String(overworld));
    await expect.poll(digits('.dist-nether')).toBe(String(nether));
});

Then('the route should have {int} items', async ({ page }, count: number) => {
    // Ensure we're on the navigate tab
    await page.locator('#tab-navigate').click();
    const stops = page.locator('.timeline-stop');
    await expect(stops).toHaveCount(count, { timeout: 3000 });
});

Then('the route should have {int} item', async ({ page }, count: number) => {
    // Ensure we're on the navigate tab
    await page.locator('#tab-navigate').click();
    const stops = page.locator('.timeline-stop');
    await expect(stops).toHaveCount(count, { timeout: 3000 });
});

// ============================================================================
// Navigate Tab Click Behavior
// ============================================================================

Given('navigation is not active', async ({ page }) => {
    // No Route view tab: nothing tracks the player
    await expect(page.locator('#view-tab-route')).toBeHidden();
});

When('I click on a shop stop', async ({ page }) => {
    // Check if nav-dialog is open (navigating mode)
    const navDialog = page.locator('#nav-dialog[open]');
    const isNavigating = await navDialog.isVisible();
    
    if (isNavigating) {
        // During navigation, click on a map marker (they show the shops). It may lie outside
        // the round map's view, or move with the map: Leaflet handles a dispatched click all the same
        const marker = page.locator('.nav-route-marker').first();
        await expect(marker).toBeAttached();
        await marker.dispatchEvent('click');
    } else {
        // Not navigating - access timeline in cart-dialog
        const cartDialog = page.locator('#cart-dialog[open]');
        if (!(await cartDialog.isVisible())) {
            await page.locator('#open-cart').click();
            await page.waitForSelector('#cart-dialog', { state: 'visible' });
        }
        await page.locator('#tab-navigate').click();
        
        // Wait for timeline to render
        await page.waitForSelector('.timeline-stop', { state: 'visible', timeout: 5000 });
        const stop = page.locator('.timeline-stop').first();
        await stop.click();
    }
});

Then('the Map view should open', async ({ page }) => {
    const mapDialog = page.locator('#map-dialog, #nav-dialog');
    await expect(mapDialog.first()).toBeVisible();
});

Then('the map shows {string} selected', async ({ page }, shop: string) => {
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText(shop);
});

Given('I am actively navigating', async ({ page, playerMock }) => {
    await setupPlayerApiMock(page, playerMock);
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.locator('.trade-row').first().locator('.add-to-cart-btn').click();
    await startNavigation(page);
});

Then('the cart is empty: the stop was bought', async ({ page }) => {
    await expect.poll(() => cartLineCount(page)).toBe(0);
});

Then('the map should stay open', async ({ page }) => {
    const navDialog = page.locator('#nav-dialog[open]');
    await expect(navDialog).toBeVisible();
});

Given('I am actively navigating to {int} shops', async ({ page, playerMock }, count: number) => {
    await setupPlayerApiMock(page, playerMock);
    await expect(page.locator('.trade-row').first()).toBeVisible();
    // One trade per shop location (trade keys start with x,y,z), so no two markers overlap
    const keys = await page.locator('.add-to-cart-btn').evaluateAll(buttons =>
        buttons.map(button => (button as HTMLElement).dataset['tradeKey'] ?? ''));
    const byLocation = new Map(keys.toReversed().map(key => [key.split(',').slice(0, 3).join(','), key]));
    const picked = [...byLocation.values()].slice(0, count);
    expect(picked, 'trades at different shops').toHaveLength(count);
    for (const key of picked) {
        await page.locator(`.add-to-cart-btn[data-trade-key="${key}"]`).click();
    }
    await startNavigation(page);
    await expect(page.locator('.nav-route-marker')).toHaveCount(count);
});

When('I click the route marker of an open stop', async ({ page }) => {
    const open = page.locator('.nav-route-marker');
    // The map (with all its markers) is drawn once Leaflet has loaded
    await expect(open.first()).toBeAttached();
    const before = await open.count();
    // The marker may lie outside the round map's view; Leaflet handles the click all the same
    await open.first().dispatchEvent('click');
    await expect(open).toHaveCount(before - 1);
});

When('I buy every stop on the navigation map', async ({ page }) => {
    const open = page.locator('.nav-route-marker');
    for (let remaining = await open.count(); remaining > 0; remaining--) {
        await open.first().dispatchEvent('click');
        await expect(open).toHaveCount(remaining - 1);
    }
});

Then('the clipboard should hold {string}', async ({ page }, text: string) => {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
});

When('I press Enter on the first stop\'s dot', async ({ page }) => {
    const dot = page.locator('#nav-timeline .timeline-dot').first();
    await dot.focus();
    await page.keyboard.press('Enter');
});

Then('the first stop\'s dot has the focus', async ({ page }) => {
    await expect(page.locator('#nav-timeline .timeline-dot').first()).toBeFocused();
});

When('I press Enter on the last stop', async ({ page }) => {
    const stop = page.locator('#nav-timeline .timeline-content').last();
    await stop.focus();
    await page.keyboard.press('Enter');
});

Then('the cart dialog is open again, the focus on the last stop', async ({ page }) => {
    await expect(page.locator('#cart-dialog')).toBeVisible();
    await expect(page.locator('#nav-timeline .timeline-content').last()).toBeFocused();
});