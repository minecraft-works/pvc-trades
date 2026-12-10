/**
 * Step definitions for the trade row context menu
 */
import { expect, type Page } from '@playwright/test';

import { Then, When } from './fixtures';

const FIRST_ROW = '.trade-row:not(.no-results)';
const MENU = '.context-menu';

/**
 * Read what the page last copied.
 * @param page - Page to read the clipboard of
 * @returns Clipboard text
 */
function readClipboard(page: Page): Promise<string> {
    return page.evaluate(() => navigator.clipboard.readText());
}

/**
 * Escape text for use inside a regular expression.
 * @param text - Literal text
 * @returns Text matching itself
 */
function escapeRegex(text: string): string {
    return text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
}

When('I right-click the first trade', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.locator(FIRST_ROW).first().click({ button: 'right' });
    await expect(page.locator(MENU)).toBeVisible();
});

When('I long-press the first trade', async ({ page }) => {
    const row = page.locator(FIRST_ROW).first();
    const box = await row.boundingBox();
    if (!box) { throw new Error('First trade row has no box'); }
    const point = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const touch = { ...point, pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true };
    await row.dispatchEvent('pointerdown', touch);
    await expect(page.locator(MENU)).toBeVisible();
    // Lifting the finger ends with a click, as on a real device
    await row.dispatchEvent('pointerup', touch);
    await row.dispatchEvent('click', point);
});

When('I tap the third trade', async ({ page }) => {
    const row = page.locator(FIRST_ROW).nth(2);
    const box = await row.boundingBox();
    if (!box) { throw new Error('Third trade row has no box'); }
    const point = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const touch = { ...point, pointerType: 'touch', pointerId: 8, isPrimary: true, button: 0, bubbles: true };
    await row.dispatchEvent('pointerdown', touch);
    await row.dispatchEvent('pointerup', touch);
    await row.dispatchEvent('click', point);
});

When('I click the third trade', async ({ page }) => {
    await page.locator(FIRST_ROW).nth(2).locator('.result-name').click();
});

When('I focus the first trade', async ({ page }) => {
    await page.locator(FIRST_ROW).first().focus();
});

When('I Ctrl+click the first trade', async ({ page }) => {
    await page.locator(FIRST_ROW).first().locator('.result-name').click({ modifiers: ['Control'] });
});

When('I Shift+click the third trade', async ({ page }) => {
    await page.locator(FIRST_ROW).nth(2).locator('.result-name').click({ modifiers: ['Shift'] });
});

When('I choose {string} from the context menu', async ({ page }, label: string) => {
    await page.locator(MENU).getByRole('menuitem', { name: label }).click();
});

Then('{int} trade(s) should be selected', async ({ page }, count: number) => {
    await expect(page.locator('.trade-row.selected')).toHaveCount(count);
});

Then('the clipboard should hold an advertisement listing {int} trade(s)', async ({ page }, count: number) => {
    await expect.poll(async () => {
        const text = await readClipboard(page);
        return text.split('\n').filter(line => line.includes(' -> ')).length;
    }).toBe(count);
    expect(await readClipboard(page)).toContain('**Selling:**');
});

Then('the clipboard should hold the coordinates of the first trade', async ({ page }) => {
    const row = page.locator(FIRST_ROW).first();
    const [x, y, z] = await row.evaluate(element => [element.dataset['x'], element.dataset['y'], element.dataset['z']]);
    await expect.poll(() => readClipboard(page)).toBe(`${x} ${y} ${z}`);
});

Then('the clipboard should hold a sentence with the item, the cost and the coordinates of the first trade', async ({ page }) => {
    const row = page.locator(FIRST_ROW).first();
    const [x, y, z] = await row.evaluate(element => [element.dataset['x'], element.dataset['y'], element.dataset['z']]);
    const itemText = await row.locator('.result-name .name-text').innerText();
    const costText = await row.locator('.cost-name .name-text').innerText();
    const item = escapeRegex(itemText.trim());
    const cost = escapeRegex(costText.trim());
    await expect.poll(() => readClipboard(page)).toMatch(
        new RegExp(String.raw`(sells|Selling) \d+ ${item} for \d+ ${cost}.* at ${x}, ${y}, ${z}`)
    );
});

Then('the context menu should be visible', async ({ page }) => {
    await expect(page.locator(MENU)).toBeVisible();
});

Then('the context menu should be closed', async ({ page }) => {
    await expect(page.locator(MENU)).toBeHidden();
});

Then('the context menu should offer a Minecraft Wiki link opening in a new tab', async ({ page }) => {
    const link = page.locator(`${MENU} a[data-wiki]`).first();
    await expect(link).toHaveAttribute('aria-label', /^Open wiki: .+/);
    await expect(link).toHaveAttribute('href', /^https:\/\/minecraft\.wiki\/w\/Special:Search\?search=.+/);
    await expect(link).toHaveAttribute('target', '_blank');
});

Then('the context menu should offer no Minecraft Wiki link', async ({ page }) => {
    await expect(page.locator(MENU)).toBeVisible();
    await expect(page.locator(`${MENU} a[data-wiki]`)).toHaveCount(0);
});

// Bulk buying and selling start from the search fields (ADR-041)
Then('the context menu should not offer to buy in bulk', async ({ page }) => {
    await expect(page.locator(MENU)).toBeVisible();
    await expect(page.locator(MENU).getByRole('menuitem', { name: /bulk/i })).toHaveCount(0);
});

/** The item a Buy or Sell search was chosen for, per page */
const searchedItems = new WeakMap<Page, string>();

const SEARCH_FIELDS: Readonly<Record<string, { id: string; param: string }>> = {
    Buying: { id: '#searchWant', param: 'buy' },
    Paying: { id: '#searchGive', param: 'pay' },
};

/**
 * The input and URL parameter of a search field
 * @param field - "Buying" or "Paying"
 * @returns Its selector and URL parameter
 */
function searchField(field: string): { id: string; param: string } {
    const found = SEARCH_FIELDS[field];
    if (!found) { throw new Error(`Unknown search field ${field}`); }
    return found;
}

When('I choose {string} for the {word} item in the context menu', async ({ page }, label: string, position: string) => {
    const items = page.locator(`${MENU} .context-menu-item`);
    const item = position === 'last' ? items.last() : items.first();
    const name = await item.locator('a, .context-menu-item-name').first().innerText();
    searchedItems.set(page, name.trim());
    await item.getByRole('menuitem', { name: label === 'Buy' ? /^Find shops selling / : /^Find shops buying / }).click();
});

Then('the context menu should not offer to sell {string}', async ({ page }, name: string) => {
    const sell = page.locator(`${MENU} .context-menu-item`).filter({ hasText: name }).locator('[data-search="pay"]');
    await expect(sell).toBeDisabled();
    await expect(sell).toHaveAttribute('aria-label', `No shop is buying ${name}`);
});

Then('the {word} search should hold that item as an exact name', async ({ page }, field: string) => {
    const name = searchedItems.get(page);
    if (!name) { throw new Error('No item was searched from the context menu'); }
    const query = `"${name.toLowerCase()}"`;
    const { id, param } = searchField(field);
    await expect(page.locator(id)).toHaveValue(query);
    await expect.poll(() => new URL(page.url()).searchParams.get(param)).toBe(query);
    await expect(page.locator(FIRST_ROW).first()).toBeVisible();
});

Then('the {word} search should be empty', async ({ page }, field: string) => {
    await expect(page.locator(searchField(field).id)).toHaveValue('');
});
