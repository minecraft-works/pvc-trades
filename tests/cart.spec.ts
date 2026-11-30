/**
 * Cart behaviour without a Gherkin equivalent yet: badge counts, the item
 * list, closing the dialog and merging repeated adds. Persistence, the
 * in-cart button state and starting navigation are covered by
 * features/cart-*.feature and features/live-navigation.feature.
 */

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

// Mock data matching the actual app structure
const MOCK_SHOP_DATA = {
    data: [
        {
            location: '100.0, 64.0, 200.0',
            world: 'world',
            recipes: [
                {
                    resultItem: { type: 'EMERALD', name: 'Emerald', amount: 3 },
                    item1: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
                    stock: 10
                }
            ]
        },
        {
            location: '-50.0, 64.0, -100.0',
            world: 'world',
            recipes: [
                {
                    resultItem: { type: 'EMERALD', name: 'Emerald', amount: 1 },
                    item1: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 5 },
                    stock: 20
                }
            ]
        },
        {
            location: '300.0, 64.0, 400.0',
            world: 'world_nether',
            recipes: [
                {
                    resultItem: { type: 'NETHERITE_SCRAP', name: 'Netherite Scrap', amount: 1 },
                    item1: { type: 'GOLD_INGOT', name: 'Gold Ingot', amount: 8 },
                    stock: 5
                }
            ]
        }
    ]
};

const ADD_BUTTON = '.add-to-cart-btn';

test.beforeEach(async ({ page }) => {
    await mockShopData(page, MOCK_SHOP_DATA);
    await openApp(page);
});

test('the badge counts every added item', async ({ page }) => {
    const badge = page.locator('#cart-badge');
    await expect(badge).toHaveClass(/hidden/);

    for (const [index, count] of ['1', '2', '3'].entries()) {
        await page.locator(ADD_BUTTON).nth(index).click();
        await expect(badge).toHaveText(count);
    }
});

test('the cart dialog lists the added items and closes with its close button', async ({ page }) => {
    await page.locator(ADD_BUTTON).nth(0).click();
    await page.locator(ADD_BUTTON).nth(1).click();
    await page.locator('#open-cart').click();

    const dialog = page.locator('#cart-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('.cart-item')).toHaveCount(2);

    await page.locator('#close-cart').click();
    await expect(dialog).toBeHidden();
});

test('adding the same trade twice raises its quantity instead of adding a row', async ({ page }) => {
    const firstAddButton = page.locator(ADD_BUTTON).first();
    await firstAddButton.click();
    await firstAddButton.click();
    await expect(page.locator('#cart-badge')).toHaveText('2');

    await page.locator('#open-cart').click();
    await expect(page.locator('.cart-item')).toHaveCount(1);
    await expect(page.locator('.qty-display').first()).toHaveText('2');
});
