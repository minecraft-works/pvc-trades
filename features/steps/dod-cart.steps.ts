/**
 * Step definitions of the touch, keyboard and error scenarios of the cart,
 * the cheaper cart, a shared cart and the bulk buy planner (Definition of
 * done, AGENTS.md)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { expectAtLeastTall, expectButtonsAtLeastTall, tabTo } from './helpers/dod-cart';
import { fullChestStock } from './helpers/full-chest';

const CART_DIALOG = '#cart-dialog';
const CART_LINE = '.cart-item';
const NOTICE = '#cheaper-cart';
const BULK_DIALOG = '#bulk-dialog';
const BUYING_BULK_BUTTON = '#bulk-search-want';
const IMPORT_DIALOG = '#cart-import-dialog';

const cartLine = (page: Page, line: number): Locator => page.locator(CART_LINE).nth(line - 1);
const bulkDialog = (page: Page): Locator => page.locator(BULK_DIALOG);

// ============================================================================
// The cart
// ============================================================================

When('I tap the cart button', async ({ page }) => {
    await page.locator('#open-cart').tap();
    await expect(page.locator(CART_DIALOG)).toBeVisible();
});

Then('the buttons of cart line {int} should be at least {int} pixels tall', async ({ page }, line: number, pixels: number) => {
    const row = cartLine(page, line);
    await expectAtLeastTall([row.locator('.remove-btn'), row.locator('.qty-minus'), row.locator('.qty-plus')], pixels);
});

When('I tap the plus button of cart line {int} {int} time(s)', async ({ page }, line: number, times: number) => {
    const row = cartLine(page, line);
    for (let tap = 0; tap < times; tap++) {
        const before = await row.locator('.qty-display').innerText();
        await row.locator('.qty-plus').tap();
        await expect(row.locator('.qty-display')).not.toHaveText(before);
    }
});

When('I tap the remove button of cart line {int}', async ({ page }, line: number) => {
    await cartLine(page, line).locator('.remove-btn').tap();
});

When('I tap Undo in the toast', async ({ page }) => {
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
});

// ============================================================================
// The cheaper cart
// ============================================================================

const review = (page: Page): Locator => page.locator(`${NOTICE} .cheaper-cart-review`);
const swapAll = (page: Page, label: string): Locator => page.locator(`${NOTICE} .cheaper-cart-use`, { hasText: label });

Then('the cheaper cart\'s buttons should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    await expectButtonsAtLeastTall(page.locator(NOTICE), pixels);
});

When('I tap the cheaper cart\'s Review', async ({ page }) => {
    await review(page).tap();
    await expect(review(page)).toHaveAttribute('aria-expanded', 'true');
});

When('I tap the review\'s {string}', async ({ page }, label: string) => {
    await swapAll(page, label).tap();
});

When('I press Tab until the cheaper cart\'s Review has the focus', async ({ page }) => {
    await tabTo(page, review(page));
});

Then('the cheaper cart\'s review is open', async ({ page }) => {
    await expect(review(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`${NOTICE} .cheaper-cart-panel`)).toBeVisible();
});

When('I press Tab until the review\'s {string} has the focus', async ({ page }, label: string) => {
    await tabTo(page, swapAll(page, label));
});

Then('the cart dialog\'s body has the focus', async ({ page }) => {
    await expect(page.locator(`${CART_DIALOG} .dialog-body`)).toBeFocused();
});

// ============================================================================
// A shared cart
// ============================================================================

Then('the share button should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    await expectAtLeastTall([page.locator('#share-cart')], pixels);
});

When('I tap the share button', async ({ page }) => {
    await page.locator('#share-cart').tap();
});

Then('the import dialog\'s buttons should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    await expectButtonsAtLeastTall(page.locator(`${IMPORT_DIALOG} .cart-import-actions`), pixels);
});

When('I tap {string} in the import dialog', async ({ page }, label: string) => {
    await page.locator(IMPORT_DIALOG).getByRole('button', { name: label, exact: true }).tap();
});

// ============================================================================
// The bulk buy planner
// ============================================================================

/**
 * The game's item type of a name: "Golden apple" is GOLDEN_APPLE
 * @param name - Item name
 * @returns Its type
 */
function itemType(name: string): string {
    return name.toUpperCase().replaceAll(' ', '_');
}

Given('the only shop selling {string} has its chest full', async ({ page }, item: string) => {
    const type = itemType(item);
    const shops = [{
        shopName: 'Orchard', shopOwner: 'Farmer 1', location: '300.0, 64.0, 0.0', world: 'World',
        // Every slot of a double chest holds what it sells: it cannot take the payment (ADR-038)
        recipes: [{ resultItem: { type, name: '', amount: 64 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: fullChestStock(type, 64) }],
    }];
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: shops }) });
    });
    await page.goto('./');
    const rows = page.locator('.trade-row', { hasText: item });
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveClass(/chest-full/u);
});

When('I tap the Buying field\'s bulk button', async ({ page }) => {
    await page.locator(BUYING_BULK_BUTTON).tap();
    await expect(bulkDialog(page)).toBeVisible();
});

Then('the bulk dialog\'s item chips and its {string} button should be at least {int} pixels tall', async ({ page }, label: string, pixels: number) => {
    const chips = await bulkDialog(page).getByRole('radiogroup', { name: 'Item' }).getByRole('radio').all();
    expect(chips.length).toBeGreaterThan(1);
    await expectAtLeastTall([...chips, bulkDialog(page).getByRole('button', { name: label, exact: true })], pixels);
});

When('I tap the item {string} in the bulk dialog', async ({ page }, name: string) => {
    const chip = bulkDialog(page).getByRole('radiogroup', { name: 'Item' }).getByRole('radio', { name, exact: true });
    await chip.tap();
    await expect(chip).toHaveAttribute('aria-checked', 'true');
});

When('I tap the bulk dialog\'s {string} button', async ({ page }, label: string) => {
    await bulkDialog(page).getByRole('button', { name: label, exact: true }).tap();
});
