/**
 * A touch screen of any width (a phone upright or on its side, a tablet):
 * what touch needs holds for every control, current and future, whatever
 * the window's width or a component's own stylesheet says.
 */

import type { Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const SHOP_DATA = {
    data: [{
        shopName: 'Shop', shopOwner: 'Owner', location: '100.0, 64.0, 200.0', world: 'world',
        recipes: [
            { resultItem: { type: 'DIAMOND', name: '', amount: 1 }, item1: { type: 'EMERALD', name: '', amount: 5 }, stock: 10 },
            { resultItem: { type: 'COOKED_BEEF', name: '', amount: 8 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 10 },
        ],
    }],
};

/** A phone upright, a phone on its side and a tablet */
const SCREENS = {
    phone: { width: 360, height: 740 },
    landscape: { width: 844, height: 390 },
    tablet: { width: 820, height: 1180 },
} as const;

test.use({ hasTouch: true, isMobile: true });

/**
 * The font size of every text field in the document, the ones in closed dialogs too
 * @param page - Page
 * @returns The field's id or class, and its font size in px
 */
const fieldFontSizes = (page: Page): Promise<{ field: string; size: number }[]> => page.evaluate(() => [
    ...document.querySelectorAll<HTMLElement>('input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select'),
].map(field => ({ field: field.id || field.className, size: Number.parseFloat(getComputedStyle(field).fontSize) })));

for (const [screen, viewport] of Object.entries(SCREENS)) {
    test.describe(`On a touch ${screen}`, () => {
        test.use({ viewport });

        test.beforeEach(async ({ page }) => {
            await mockShopData(page, SHOP_DATA);
            await openApp(page);
        });

        test('every text field is 16px at least, or iOS zooms the page in when it takes the focus', async ({ page }) => {
            // A field drawn later, smaller by its own style, is no exception
            await page.evaluate(() => {
                const field = document.createElement('input');
                field.id = 'later-field';
                field.style.fontSize = '11px';
                document.body.append(field);
            });
            const sizes = await fieldFontSizes(page);
            expect(sizes.map(({ field }) => field)).toEqual(expect.arrayContaining(['searchWant', 'searchGive', 'later-field']));
            for (const { field, size } of sizes) { expect(size, field).toBeGreaterThanOrEqual(16); }
        });

        test('a quick second tap on any control is a second press, never a double-tap zoom', async ({ page }) => {
            // Controls drawn later (a dialog's) are no exception
            await page.locator('.trade-row .add-to-cart-btn').first().tap();
            await page.locator('#open-cart').tap();
            await expect(page.locator('#cart-dialog .dialog-stepper-button').first()).toBeVisible();
            const zoomable = await page.evaluate(() => [
                ...document.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="tab"], [role="row"]'),
            ].filter(control => control.getClientRects().length > 0 && getComputedStyle(control).touchAction === 'auto')
                .map(control => control.id || control.className));
            expect(zoomable).toEqual([]);
        });

        test('the small buttons of the search and the map reach a finger\'s height, each its own', async ({ page }) => {
            // The field's own buttons show once it has a search
            await page.locator('#searchWant').fill('diamond');
            await page.locator('#searchWant').press('Enter');
            await expect(page.locator('#clear-search-want')).toBeVisible();
            const searchMisses = await reachMisses(page);
            expect(searchMisses.checked).toEqual(expect.arrayContaining(['open-help', 'open-rates', 'open-cart', 'swap-search', 'clear-search-want']));
            expect(searchMisses.misses).toEqual([]);

            // The Map view's shop card: its trades button and each trade's +
            await page.locator('.trade-row').first().locator('.distance').tap();
            await expect(page.locator('.map-result-add').first()).toBeVisible();
            const mapMisses = await reachMisses(page);
            expect(mapMisses.checked).toEqual(expect.arrayContaining(['map-shop-trades-btn touch-reach', 'map-result-add touch-reach']));
            expect(mapMisses.misses).toEqual([]);
        });
    });
}

/**
 * Touch each shown control that reaches (.touch-reach) just inside a finger's height above and
 * below its middle: the touch must land on that control, not beside it or on another one
 * @param page - Page
 * @returns The controls checked (id or class) and the touches that missed
 */
function reachMisses(page: Page): Promise<{ checked: string[]; misses: string[] }> {
    return page.evaluate(() => {
        const reach = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target')) / 2 - 1;
        const checked: string[] = [];
        const misses: string[] = [];
        for (const control of document.querySelectorAll<HTMLElement>('.touch-reach')) {
            const box = control.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) { continue; }
            const name = control.id || control.className;
            checked.push(name);
            const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
            for (const dy of [-reach, reach]) {
                const hit = document.elementFromPoint(x, y + dy);
                if (!hit || !control.contains(hit)) { misses.push(`${name} at ${String(dy)}: ${hit?.id || hit?.className || 'nothing'}`); }
            }
        }
        return { checked, misses };
    });
}
