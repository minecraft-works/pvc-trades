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
    });
}
