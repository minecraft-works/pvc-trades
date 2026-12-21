/**
 * Step definitions for sharing a cart as a link and opening such a link
 */
import { expect, type Page } from '@playwright/test';

import { decodeShare, encodeShare } from '../../src/cart/share-codec';
import { Given, Then, When } from './fixtures';

const IMPORT_DIALOG = '#cart-import-dialog';
const TRADE_ROW = '.trade-row';
const FRAGMENT = '#cart=';

/** Trades of the mock shop data by the name the scenarios use, as a part of their trade key */
const TRADE_KEY_PARTS: Readonly<Record<string, string>> = {
    'Emerald for Diamond': 'Emerald,Diamond',
    'Diamond sword': 'Diamond sword',
};

// The part of a trade key that identifies a mock trade by the name the scenarios use
function keyPartOf(name: string): string {
    const part = TRADE_KEY_PARTS[name];
    if (part === undefined) { throw new Error(`Unknown trade "${name}"`); }
    return part;
}

// The trade key of a trade shown in the table
async function tradeKey(page: Page, name: string): Promise<string> {
    const key = await page.locator(`.add-to-cart-btn[data-trade-key*="${keyPartOf(name)}"]`).first().getAttribute('data-trade-key');
    if (key === null) { throw new Error(`No trade key for "${name}"`); }
    return key;
}

// The text after `#cart=` for a cart of trades
async function cartLink(items: [string, number][]): Promise<string> {
    const text = await encodeShare({ i: items });
    if (text === undefined) { throw new Error('The cart cannot be shared'); }
    return text;
}

// Open the app anew with a fragment, as when following a link from a chat
async function openWithFragment(page: Page, text: string): Promise<void> {
    await page.goto('about:blank');
    await page.goto(`./${FRAGMENT}${text}`);
    await expect(page.locator(TRADE_ROW).first()).toBeVisible();
}

// The items in the cart, as trade key parts and quantities
function cartContents(page: Page): Promise<{ key: string; quantity: number }[]> {
    return page.evaluate(() => {
        const stored: { trade: { resultName: string; costName: string }; quantity: number }[] = JSON.parse(localStorage.getItem('shop-trades-cart') ?? '[]');
        return stored.map(item => ({ key: `${item.trade.resultName},${item.trade.costName}`, quantity: item.quantity }));
    });
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the browser has no system share sheet but can use the clipboard', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
});

Given('the browser has no system share sheet and refuses clipboard access', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
        Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('denied')), configurable: true });
    });
});

const SHARE_CODE = /share-lazy/;

Given('the code for opening cart links cannot be loaded', async ({ page }) => {
    await page.route(SHARE_CODE, route => route.abort());
});

Given('the browser has a system share sheet that records what it is given', async ({ page }) => {
    await page.addInitScript(() => {
        const shared: unknown[] = [];
        Object.defineProperties(globalThis, { __shared: { value: shared } });
        Object.defineProperties(navigator, {
            canShare: { value: () => true, configurable: true },
            share: { value: (data: unknown) => { shared.push(data); return Promise.resolve(); }, configurable: true },
        });
    });
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I click the share button', async ({ page }) => {
    await page.locator('#share-cart').click();
});

When('the code for opening cart links can be loaded again', async ({ page }) => {
    await page.unroute(SHARE_CODE);
});

When('I choose {string} in the message', async ({ page }, label: string) => {
    await page.locator('#toast-region .toast').getByRole('button', { name: label, exact: true }).click();
});

When('I add one more of the trade in the cart dialog', async ({ page }) => {
    await page.locator('#cart-dialog .qty-plus').first().click();
});

When('I open a link to {int} of the {string} trade', async ({ page }, quantity: number, name: string) => {
    await openWithFragment(page, await cartLink([[await tradeKey(page, name), quantity]]));
});

When('I paste a link to {int} of the {string} trade into the open page', async ({ page }, quantity: number, name: string) => {
    const text = await cartLink([[await tradeKey(page, name), quantity]]);
    await page.evaluate(hash => { globalThis.location.hash = hash; }, `${FRAGMENT}${text}`);
});

When('I open a link to the {string} trade at an old price and a trade that no longer exists', async ({ page }, name: string) => {
    const key = await tradeKey(page, name);
    const oldKey = key.replace(/\|[^#]*/, '|1:99');
    await openWithFragment(page, await cartLink([[oldKey, 1], ['5,5,5,overworld,Vanished,Thing|1:1', 1]]));
});

When('I open a link with an invalid cart', async ({ page }) => {
    await openWithFragment(page, '1z.this-is-not-a-cart');
});

When('I choose {string} in the import dialog', async ({ page }, label: string) => {
    await page.locator(IMPORT_DIALOG).getByRole('button', { name: label, exact: true }).click();
});

When('I go back to the page before the search', async ({ page }) => {
    // The search takes a history entry of its own once the address records it
    await expect.poll(() => page.url()).toContain('buy=');
    await page.goBack();
    await expect(page.locator('#searchWant')).toHaveValue('');
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('I should see the message {string}', async ({ page }, message: string) => {
    await expect(page.locator('#toast-region .toast', { hasText: message })).toBeVisible();
});

Then('the clipboard should hold a link to the {string} trade', async ({ page }, name: string) => {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(FRAGMENT);
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link.startsWith(new URL('./', page.url()).href)).toBe(true);
    const payload = await decodeShare(link.slice(link.indexOf(FRAGMENT) + FRAGMENT.length));
    expect(payload?.i).toHaveLength(1);
    expect(payload?.i[0]?.[0]).toContain(keyPartOf(name));
});

Then('the share sheet should have been given a link to the {string} trade', async ({ page }, name: string) => {
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
    const [shared] = await page.evaluate(() => (globalThis as unknown as { __shared: { url: string }[] }).__shared);
    const url = shared?.url ?? '';
    expect(url.startsWith(new URL('./', page.url()).href)).toBe(true);
    const payload = await decodeShare(url.slice(url.indexOf(FRAGMENT) + FRAGMENT.length));
    expect(payload?.i[0]?.[0]).toContain(keyPartOf(name));
});

Then('the cart link field should show a link', async ({ page }) => {
    const field = page.locator('#share-cart-url');
    await expect(field).toBeVisible();
    await expect(field).toHaveValue(/#cart=1z\./);
});

Then('the cart link field should be hidden', async ({ page }) => {
    await expect(page.locator('#share-cart-url')).toBeHidden();
    await expect(page.locator('#share-cart-url')).toHaveValue('');
});

Then('the share button should be hidden', async ({ page }) => {
    await expect(page.locator('#share-cart')).toBeHidden();
});

Then('the import dialog should list {int} trade(s)', async ({ page }, count: number) => {
    await expect(page.locator(IMPORT_DIALOG)).toBeVisible();
    await expect(page.locator(`${IMPORT_DIALOG} .cart-import-item`)).toHaveCount(count);
});

Then('the import dialog should offer {string} and {string}', async ({ page }, first: string, second: string) => {
    await expect(page.locator(`${IMPORT_DIALOG} .cart-import-actions button`)).toHaveText([first, second]);
});

Then('the import dialog should offer {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string) => {
    await expect(page.locator(`${IMPORT_DIALOG} .cart-import-actions button`)).toHaveText([first, second, third]);
});

Then('the import dialog should list a changed price for {string}', async ({ page }, name: string) => {
    const item = page.locator(`${IMPORT_DIALOG} .cart-import-item`, { hasText: 'Price changed' });
    await expect(item).toHaveCount(1);
    await expect(item).toContainText(name);
});

Then('the import dialog should list a trade that is no longer available', async ({ page }) => {
    await expect(page.locator(`${IMPORT_DIALOG} .cart-import-item.missing`)).toContainText('No longer available');
});

Then('the import dialog should be closed', async ({ page }) => {
    await expect(page.locator(IMPORT_DIALOG)).toBeHidden();
});

Then('the cart dialog should be open', async ({ page }) => {
    await expect(page.locator('#cart-dialog')).toBeVisible();
});

Then('the address should have no cart fragment', async ({ page }) => {
    await expect(page).not.toHaveURL(/cart=/);
});

Then('the cart should hold {int} of the {string} trade', async ({ page }, quantity: number, name: string) => {
    const part = keyPartOf(name);
    await expect.poll(async () => {
        const items = await cartContents(page);
        return items.find(item => item.key.includes(part))?.quantity;
    }).toBe(quantity);
});

Then('the cart should not hold the {string} trade', async ({ page }, name: string) => {
    const part = keyPartOf(name);
    const items = await cartContents(page);
    expect(items.some(item => item.key.includes(part))).toBe(false);
});
