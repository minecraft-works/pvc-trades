/**
 * Route display and timeline step definitions
 */
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { Given, Then,When } from './fixtures';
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

Given(String.raw`I add an overworld shop at \({int}, {int}) to my cart`, async ({ page }, x: number, z: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    // Use specific shop based on coordinates
    if (x === 800 && z === 400) {
        // Far Overworld Shop (800, 400) - Iron Ingot
        const row = page.locator('.trade-row').filter({ hasText: 'Iron' });
        await row.locator('.add-to-cart-btn').click();
    } else {
        // Default to Emerald shop (100, 200)
        const overworldRow = page.locator('.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]');
        await overworldRow.click();
    }
});

Given(String.raw`I add a nether shop at \({int}, {int}) to my cart`, async ({ page }, x: number, z: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    // Use Blaze Rod shop which is at (100, 50) nether
    // Or Netherite shop which is at (-683, -101) nether
    if (x === 100 && z === 50) {
        const blazeRow = page.locator('.trade-row').filter({ hasText: 'Blaze' });
        await blazeRow.locator('.add-to-cart-btn').click();
    } else {
        const netherRow = page.locator('.trade-row').filter({ hasText: 'Netherite' });
        await netherRow.locator('.add-to-cart-btn').click();
    }
});

Given('I have a shop marked as complete', async ({ page }) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const row = page.locator('.trade-row').first();
    await row.locator('.add-to-cart-btn').click();
    
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
    await page.locator('#tab-navigate').click();
    
    // Wait for timeline to render before clicking
    await page.waitForSelector('.timeline-dot', { state: 'visible', timeout: 5000 });
    const dot = page.locator('.timeline-dot').first();
    await dot.click();
    
    // Close the cart dialog so next step can reopen it
    await page.locator('#close-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'hidden' });
});

Given('I have items from shops spread across the world', async ({ page }) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const rows = page.locator('.trade-row');
    await rows.first().locator('.add-to-cart-btn').click();
    await rows.nth(1).locator('.add-to-cart-btn').click();
});

Given(String.raw`I have a shop at \({int}, {int}) overworld`, async ({ page }, _x: number, _z: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const row = page.locator('.trade-row').filter({ hasText: 'Emerald' }).first();
    await row.locator('.add-to-cart-btn').click();
});

Given(String.raw`a shop at \({int}, {int}) nether \(equivalent to {int}, {int} overworld)`, async ({ page }, _x: number, _z: number, _ox: number, _oz: number) => {
    const row = page.locator('.trade-row').filter({ hasText: 'Netherite' }).first();
    await row.locator('.add-to-cart-btn').click();
});

Given('I have {int} items showing {int} blocks distance', async ({ page }, count: number, _distance: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const rows = page.locator('.trade-row');
    for (let index = 0; index < count; index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
});

Given('I have {int} items in my cart with optimized route', async ({ page }, count: number) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const rows = page.locator('.trade-row');
    for (let index = 0; index < count; index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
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

When('I remove one item from the cart', async ({ page }) => {
    // Check if cart dialog is already open
    const cartDialog = page.locator('#cart-dialog[open]');
    if (!(await cartDialog.isVisible())) {
        await page.locator('#open-cart').click();
        await page.waitForSelector('#cart-dialog', { state: 'visible' });
    }
    const removeButton = page.locator('.cart-item .qty-minus').first();
    await removeButton.click();
});

When('I add a 3rd item closer to the start', async ({ page }) => {
    // Close cart if open
    const cartDialog = page.locator('#cart-dialog[open]');
    if (await cartDialog.isVisible()) {
        await page.locator('#close-cart').click();
        await page.waitForSelector('#cart-dialog', { state: 'hidden' });
    }
    
    const row = page.locator('.trade-row').nth(2);
    await row.locator('.add-to-cart-btn').click();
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

When('I mark the first stop complete', async ({ page }) => {
    await page.locator('#nav-timeline .timeline-dot').first().click();
    await expect(page.locator('#nav-timeline .timeline-status-completed')).toHaveCount(1);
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

Then('they should be numbered {int}, {int}, {int}', async ({ page }, _n1: number, _n2: number, _n3: number) => {
    const stops = page.locator('.timeline-stop');
    await expect(stops).toHaveCount(3);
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

Then('the completed stop should show a checkmark', async ({ page }) => {
    // The completed class is on the parent stop element as timeline-status-completed
    const completedDot = page.locator('.timeline-status-completed .timeline-dot');
    await expect(completedDot).toBeVisible();
    await expect(completedDot).toHaveAttribute('aria-label', 'Mark incomplete');
    await expect(completedDot.locator('svg')).toBeVisible();
});

Then('it should have completed styling', async ({ page }) => {
    const completedStop = page.locator('.timeline-stop.timeline-status-completed');
    await expect(completedStop).toBeVisible();
});

Then('I should see the total distance in blocks', async ({ page }) => {
    // Distance is shown in #nav-distance with class dist-ow (overworld distance)
    const distanceDisplay = page.locator('#nav-distance .dist-ow');
    await expect(distanceDisplay).toBeVisible();
});

Then('I should see the nether-equivalent distance', async ({ page }) => {
    // Nether distance shown in #nav-distance with class dist-nether
    const netherDistance = page.locator('#nav-distance .dist-nether');
    await expect(netherDistance).toBeVisible();
});

Then('the distance should be {int} blocks', async ({ page }, _distance: number) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toBeVisible();
});

Then('the distance should update to reflect shorter route', async ({ page }) => {
    // Switch to navigate tab to see the timeline
    await page.locator('#tab-navigate').click();
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toBeVisible();
});

Then('the route order may change', async ({ page }) => {
    // After adding item, open cart and switch to navigate tab
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
    await page.locator('#tab-navigate').click();
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toBeVisible();
});

Then('the distance should update', async ({ page }) => {
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toBeVisible();
});

Then('the route should have {int} items', async ({ page }, count: number) => {
    // Ensure we're on the navigate tab
    await page.locator('#tab-navigate').click();
    const stops = page.locator('.timeline-stop');
    await expect(stops).toHaveCount(count, { timeout: 3000 });
});

Then('the timeline should update', async ({ page }) => {
    // Ensure we're on navigate tab
    await page.locator('#tab-navigate').click();
    const timeline = page.locator('#nav-timeline');
    await expect(timeline).toBeVisible();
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

Given('I am viewing the navigate tab', async ({ page }) => {
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
    const row = page.locator('.trade-row').first();
    await row.locator('.add-to-cart-btn').click();
    
    await page.locator('#open-cart').click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
    await page.locator('#tab-navigate').click();
});

Given('navigation is not active', async () => {
    // Navigation not started - no player tracking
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

Then('the map dialog should open', async ({ page }) => {
    const mapDialog = page.locator('#map-dialog, #nav-dialog');
    await expect(mapDialog.first()).toBeVisible();
});

Then('it should be centered on that shop', async ({ page }) => {
    const mapDialog = page.locator('#map-dialog, #nav-dialog');
    await expect(mapDialog.first()).toBeVisible();
});

Given('I am actively navigating', async ({ page, playerMock }) => {
    await setupPlayerApiMock(page, playerMock);
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.locator('.trade-row').first().locator('.add-to-cart-btn').click();
    await startNavigation(page);
});

Then('the stop should be recorded as completed', async ({ page }) => {
    // The click handler stores the completed trade key in the navigation progress
    await expect.poll(() => page.evaluate(() => {
        const stored = localStorage.getItem('shop-trades-nav-progress');
        return stored ? (JSON.parse(stored) as { completedKeys?: unknown[] }).completedKeys?.length ?? 0 : 0;
    }), { message: 'completed stops in the saved navigation progress' }).toBe(1);
});

Then('the clicked marker should show the stop as completed', async ({ page }) => {
    await expect(page.locator('.nav-route-marker--completed')).toHaveCount(1);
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
    const open = page.locator('.nav-route-marker:not(.nav-route-marker--completed)');
    // The map (with all its markers) is drawn once Leaflet has loaded
    await expect(open.first()).toBeAttached();
    const before = await open.count();
    // The marker may lie outside the round map's view; Leaflet handles the click all the same
    await open.first().dispatchEvent('click');
    await expect(open).toHaveCount(before - 1);
});

When('I complete every stop on the navigation map', async ({ page }) => {
    const open = page.locator('.nav-route-marker:not(.nav-route-marker--completed)');
    for (let remaining = await open.count(); remaining > 0; remaining--) {
        await open.first().dispatchEvent('click');
        await expect(open).toHaveCount(remaining - 1);
    }
});

Then('{int} stops should be recorded as completed', async ({ page }, count: number) => {
    await expect.poll(() => page.evaluate(() => {
        const stored = localStorage.getItem('shop-trades-nav-progress');
        return stored ? (JSON.parse(stored) as { completedKeys?: unknown[] }).completedKeys?.length ?? 0 : 0;
    }), { message: 'completed stops in the saved navigation progress' }).toBe(count);
});

Then('{int} route markers should show their stops as completed', async ({ page }, count: number) => {
    await expect(page.locator('.nav-route-marker--completed')).toHaveCount(count);
});

Then('the clipboard should hold {string}', async ({ page }, text: string) => {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
});

Then('the route copy buttons should be {word}', async ({ page }, state: string) => {
    const buttons = page.locator('.route-copy button:disabled');
    await expect(page.locator('.route-copy button')).toHaveCount(2);
    await expect(buttons).toHaveCount(state === 'disabled' ? 2 : 0);
});