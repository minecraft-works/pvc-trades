/**
 * Cart management step definitions
 */
import { expect, type Page } from '@playwright/test';

import { Given, Then,When } from './fixtures';

// Constants for selectors and text
const EMERALD_TEXT = 'Emerald';
const DIAMOND_TEXT = 'Diamond';
const OPEN_CART_SELECTOR = '#open-cart';
const CLOSE_CART_SELECTOR = '#close-cart';
const CART_DIALOG_SELECTOR = '#cart-dialog';
const ADD_TO_CART_BTN_SELECTOR = '.add-to-cart-btn';
const EMERALD_DIAMOND_TRADE_SELECTOR = '.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]';
const QTY_PLUS_SELECTOR = '.cart-item .qty-plus';
const QTY_MINUS_SELECTOR = '.cart-item .qty-minus';
const TRADE_ROW_SELECTOR = '.trade-row';

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('I add a trade to the cart', async ({ page }) => {
    // Find the specific trade that gives Emerald and costs Diamond (Overworld Shop at 100,64,200)
    // data-trade-key format: x,y,z,world,resultItem,costItem|amounts
    const addButton = page.locator(EMERALD_DIAMOND_TRADE_SELECTOR);
    await addButton.click();
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I open the cart dialog', async ({ page }) => {
    await page.locator(OPEN_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'visible' });
});

When('I increase the quantity to {int}', async ({ page }, quantity: number) => {
    await page.locator(OPEN_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'visible' });
    
    const plusButton = page.locator(QTY_PLUS_SELECTOR).first();
    
    for (let index = 1; index < quantity; index++) {
        await plusButton.click();
    }
    
    await page.locator(CLOSE_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'hidden' });
});

When('I click the add button for a trade', async ({ page }) => {
    // Use the same specific trade that gives Emerald and costs Diamond
    const addButton = page.locator(EMERALD_DIAMOND_TRADE_SELECTOR);
    await addButton.click();
});

When('I right-click the add button for a trade', async ({ page }) => {
    await page.locator(EMERALD_DIAMOND_TRADE_SELECTOR).click({ button: 'right' });
});

Then('the add button should show the quantity {int}', async ({ page }, quantity: number) => {
    await expect(page.locator(EMERALD_DIAMOND_TRADE_SELECTOR)).toHaveAttribute('data-qty', String(quantity));
});

Then('the add button should show no quantity', async ({ page }) => {
    await expect(page.locator(EMERALD_DIAMOND_TRADE_SELECTOR)).not.toHaveAttribute('data-qty');
});

When('I remove the trade from the cart', async ({ page }) => {
    await page.locator(OPEN_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'visible' });
    
    const removeButton = page.locator(QTY_MINUS_SELECTOR).first();
    await removeButton.click();
    
    await page.locator(CLOSE_CART_SELECTOR).click();
});

When('I decrease the quantity to zero', async ({ page }) => {
    const minusButton = page.locator(QTY_MINUS_SELECTOR).first();
    await minusButton.click();
});

When('I close the cart dialog', async ({ page }) => {
    await page.locator(CLOSE_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'hidden' });
});

When('I click clear cart once', async ({ page }) => {
    await page.locator('#clear-cart').click();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the clear cart button should ask for confirmation', async ({ page }) => {
    await expect(page.locator('#clear-cart')).toHaveText('Click again to clear');
    await expect(page.locator(CART_DIALOG_SELECTOR)).toBeVisible();
});

Then('I should see total costs showing {string}', async ({ page }, expectedText: string) => {
    const costsContainer = page.locator('#cart-costs');
    await expect(costsContainer).toBeVisible();
    await expect(costsContainer).toContainText(expectedText);
});

Then('I should see total gains showing {string}', async ({ page }, expectedText: string) => {
    const gainsContainer = page.locator('#cart-gains');
    await expect(gainsContainer).toBeVisible();
    await expect(gainsContainer).toContainText(expectedText);
});

Then('the button should show {string} styling', async ({ page }, style: string) => {
    // Check the same specific button that was clicked (Emerald,Diamond trade)
    const button = page.locator(EMERALD_DIAMOND_TRADE_SELECTOR);
    
    await (style === 'in-cart' ? expect(button).toHaveClass(/in-cart/) : expect(button).not.toHaveClass(/in-cart/));
});

Then('the button icon should change to a checkmark', async ({ page }) => {
    // Check the same specific button that was clicked (Emerald,Diamond trade)
    const button = page.locator(EMERALD_DIAMOND_TRADE_SELECTOR);
    await expect(button).toHaveClass(/in-cart/);
});

Then('the add button should show default styling', async ({ page }) => {
    // Check the same specific button (Emerald,Diamond trade)
    const button = page.locator(EMERALD_DIAMOND_TRADE_SELECTOR);
    await expect(button).not.toHaveClass(/in-cart/);
});

Then('the cart badge should be hidden', async ({ page }) => {
    const badge = page.locator('#cart-badge');
    await expect(badge).toHaveClass(/hidden/);
});

Then('reopening the cart should show empty message', async ({ page }) => {
    await page.locator(OPEN_CART_SELECTOR).click();
    await page.waitForSelector(CART_DIALOG_SELECTOR, { state: 'visible' });
    
    const emptyMessage = page.locator('.cart-empty');
    await expect(emptyMessage).toBeVisible();
});

Then('the clear cart button should be hidden', async ({ page }) => {
    await expect(page.locator('#clear-cart')).toBeHidden();
});

// ============================================================================
// Removing lines, undo and the line's look
// ============================================================================

const CART_LINE_SELECTOR = '.cart-item';
const REMOVE_BUTTON_SELECTOR = '.cart-item .remove-btn';
const UNDO_TOAST_SELECTOR = '.toast';

/**
 * Click the + of the trade row whose item has exactly this name
 * @param page - The page
 * @param name - Item name as the table shows it
 */
async function addTradeByName(page: Page, name: string): Promise<void> {
    const nameCell = page.locator('.result-name .name-text', { hasText: new RegExp(`^${name}$`, 'i') });
    await page.locator(TRADE_ROW_SELECTOR).filter({ has: nameCell }).locator(ADD_TO_CART_BTN_SELECTOR).first().click();
}

Given('I add the {string} trade to the cart', async ({ page }, name: string) => {
    await addTradeByName(page, name);
});

Given('I add the {string}, {string} and {string} trades to the cart', async ({ page }, first: string, second: string, third: string) => {
    for (const name of [first, second, third]) {
        await addTradeByName(page, name);
    }
    await expect(page.locator('#cart-badge')).toHaveText('3');
});

Given('I raise the quantity of cart line {int} to {int}', async ({ page }, line: number, quantity: number) => {
    const cartLine = page.locator(CART_LINE_SELECTOR).nth(line - 1);
    for (let index = 1; index < quantity; index++) {
        await cartLine.locator('.qty-plus').click();
    }
    await expect(cartLine.locator('.qty-display')).toHaveText(String(quantity));
});

When('I remove cart line {int}', async ({ page }, line: number) => {
    await page.locator(REMOVE_BUTTON_SELECTOR).nth(line - 1).click();
});

When('I clear the cart', async ({ page }) => {
    await page.locator('#clear-cart').click();
    await page.locator('#clear-cart').click();
    await expect(page.locator(CART_DIALOG_SELECTOR)).toBeHidden();
});

When('I click Undo in the toast', async ({ page }) => {
    await page.locator(UNDO_TOAST_SELECTOR).getByRole('button', { name: 'Undo' }).click();
});

Then('the cart lines should be {string}, {string}', async ({ page }, first: string, second: string) => {
    await expect(page.locator(`${CART_LINE_SELECTOR} strong`)).toHaveText([first, second]);
});

Then('the cart lines should be {string}, {string}, {string}', async ({ page }, first: string, second: string, third: string) => {
    await expect(page.locator(`${CART_LINE_SELECTOR} strong`)).toHaveText([first, second, third]);
});

Then('cart line {int} should have the quantity {int}', async ({ page }, line: number, quantity: number) => {
    await expect(page.locator(CART_LINE_SELECTOR).nth(line - 1).locator('.qty-display')).toHaveText(String(quantity));
});

Then('a toast should say {string} with an Undo button', async ({ page }, message: string) => {
    const toast = page.locator(UNDO_TOAST_SELECTOR, { hasText: message });
    await expect(toast.locator('.toast-message')).toHaveText(message);
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
});

Then('the remove button should be labelled {string}', async ({ page }, label: string) => {
    await expect(page.locator(REMOVE_BUTTON_SELECTOR).first()).toHaveAccessibleName(label);
});

Then('the remove button should lead the cart line, at least {int} pixels left of the minus button', async ({ page }, pixels: number) => {
    const line = page.locator(CART_LINE_SELECTOR).first();
    await expect.poll(async () => {
        const [row, remove, title, minus] = await Promise.all([line, line.locator('.remove-btn'), line.locator('.dialog-row-title'), line.locator('.qty-minus')]
            .map(async locator => locator.boundingBox()));
        if (!row || !remove || !title || !minus) { return 'not laid out'; }
        if (remove.x - row.x > 8 || remove.x + remove.width > title.x) { return 'remove is not first'; }
        return minus.x - (remove.x + remove.width) >= pixels ? 'apart' : 'too close';
    }).toBe('apart');
});

Then('the cart line should show the enchantments {string}', async ({ page }, badge: string) => {
    const line = page.locator(CART_LINE_SELECTOR).first();
    await expect(line.locator('.item-enchants')).toHaveText(badge);
});

Then('cart line {int} should buy {string} for {string}', async ({ page }, line: number, item: string, price: string) => {
    const cartLine = page.locator(CART_LINE_SELECTOR).nth(line - 1);
    await expect(cartLine.locator('.dialog-row-title strong')).toHaveText(item);
    await expect(cartLine.locator('.cart-item-price')).toHaveText(price);
});

/**
 * Where the cart lines' prices and the totals sit against what the lines buy
 * @param page - The page
 * @returns 'right', 'under' or how else it is laid out
 */
async function pricePlacement(page: Page): Promise<string> {
    const lines = await page.locator(CART_LINE_SELECTOR).all();
    const boxes = await Promise.all(lines.map(async line => Promise.all(
        [line.locator('.dialog-row-title strong'), line.locator('.cart-item-price')].map(async locator => locator.boundingBox()),
    )));
    const placements = new Set(boxes.map(([item, price]) => {
        if (!item || !price) { return 'not laid out'; }
        if (price.x >= item.x + item.width && price.y < item.y + item.height) { return `right at ${Math.round(price.x)}`; }
        if (price.y >= item.y + item.height && Math.abs(price.x - item.x) <= 2) { return 'under'; }
        return 'elsewhere';
    }));
    const [placement] = placements;
    if (placements.size > 1) { return [...placements].join(', '); }
    return placement?.startsWith('right') ? 'right' : (placement ?? 'no lines');
}

Then('the prices should line up in one column, right of what you buy', async ({ page }) => {
    await expect.poll(async () => pricePlacement(page)).toBe('right');
});

Then('the price should be under what you buy', async ({ page }) => {
    await expect.poll(async () => pricePlacement(page)).toBe('under');
});

Then('the totals should be under a rule, the items under what you buy and the costs under the prices', async ({ page }) => {
    const line = page.locator(CART_LINE_SELECTOR).first();
    await expect(page.locator('.cart-lists')).toHaveCSS('border-top-style', 'solid');
    await expect.poll(async () => {
        const [item, price, items, costs] = await Promise.all([
            line.locator('.dialog-row-title strong'), line.locator('.cart-item-price'), page.locator('#cart-gains'), page.locator('#cart-costs'),
        ].map(async locator => locator.boundingBox()));
        if (!item || !price || !items || !costs) { return 'not laid out'; }
        return Math.abs(items.x - item.x) <= 1 && Math.abs(costs.x - price.x) <= 1 && items.y > price.y ? 'aligned' : 'misaligned';
    }).toBe('aligned');
});

When('I press Enter twice on the plus button of cart line {int}', async ({ page }, line: number) => {
    const plus = page.locator(CART_LINE_SELECTOR).nth(line - 1).locator('.qty-plus');
    await plus.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
});

Then('the plus button of cart line {int} has the focus', async ({ page }, line: number) => {
    await expect(page.locator(CART_LINE_SELECTOR).nth(line - 1).locator('.qty-plus')).toBeFocused();
});