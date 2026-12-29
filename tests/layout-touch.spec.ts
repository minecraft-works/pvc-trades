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
    }, {
        // A shop in the other world: the Map view offers to switch to it
        shopName: 'Nether shop', shopOwner: 'Owner', location: '10.0, 64.0, 20.0', world: 'world_nether',
        recipes: [{ resultItem: { type: 'QUARTZ', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 10 }],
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

        test('the page behind an open field menu is dimmed, with the bar that closes it: a tap there only closes the menu', async ({ page }) => {
            await page.locator('#searchWant').tap();
            await expect(page.locator('#searchWant-suggestions')).toBeVisible();
            await expect(page.locator('.search-menu-done')).toBeVisible();
            await expect(page.locator('.search-menu-backdrop')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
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

        test('the small buttons of the search and the Map view reach a finger\'s height, each its own', async ({ page }) => {
            // The field's own buttons show once it has a search
            await page.locator('#searchWant').fill('diamond');
            await page.locator('#searchWant').press('Enter');
            await expect(page.locator('#clear-search-want')).toBeVisible();
            const searchMisses = await reachMisses(page);
            expect(searchMisses.checked).toEqual(expect.arrayContaining(['open-help', 'open-rates', 'open-cart', 'swap-search', 'clear-search-want']));
            expect(searchMisses.misses).toEqual([]);

            // The Map view's shop context menu (its trades button and each trade's +) and its world switch,
            // for the whole search: its shops are in both worlds
            await page.locator('#clear-search-want').tap();
            await page.locator('#view-tab-map').tap();
            const dot = page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)').first();
            await expect(dot).toBeVisible();
            const dotBox = await dot.boundingBox();
            if (!dotBox) { throw new Error('Shop dot missing'); }
            const touch = { clientX: dotBox.x + dotBox.width / 2, clientY: dotBox.y + dotBox.height / 2, pointerType: 'touch', pointerId: 12, isPrimary: true, bubbles: true };
            await dot.dispatchEvent('pointerdown', touch);
            await expect(page.locator('.context-menu .map-result-add').first()).toBeVisible();
            await dot.dispatchEvent('pointerup', touch);
            await expect(page.locator('#map-world-toggle')).toBeVisible();
            const mapMisses = await reachMisses(page, '#map-dialog .touch-reach, .context-menu .touch-reach');
            expect(mapMisses.checked).toEqual(expect.arrayContaining(['map-shop-trades-btn touch-reach', 'map-result-add touch-reach', 'map-world-toggle']));
            expect(mapMisses.misses).toEqual([]);
        });

        test('a row\'s ★ and +, a filter\'s ✕ and a recent search\'s ✕ are a finger wide and tall, each its own', async ({ page }) => {
            await page.goto('./?near=spawn-1000');
            await expect(page.locator('.trade-row').first()).toBeVisible();
            const rows = await fingerMisses(page, ['.trade-row .favorite-star', '.trade-row .add-to-cart-btn', '.scope-pill-clear']);
            expect(rows).toEqual([]);

            // A search made is offered again when the field is empty
            await page.locator('#searchWant').fill('diamond');
            await page.locator('#searchWant').press('Enter');
            await expect(page.locator('.trade-row').first()).toBeVisible();
            await page.locator('#searchWant').fill('');
            await page.locator('#searchWant').tap();
            await expect(page.locator('.suggestion-forget').first()).toBeVisible();
            expect(await fingerMisses(page, ['.suggestion-forget'])).toEqual([]);
        });
    });
}

/**
 * How wide and tall the first shown control of each kind is to a finger: the run of points
 * through its middle, across and down, where a touch lands on it (its reach included)
 * @param page - Page
 * @param selectors - The kinds of control
 * @returns Each kind with the width and height a touch finds it over (0 when none shows)
 */
function fingerMisses(page: Page, selectors: readonly string[]): Promise<string[]> {
    return page.evaluate((kinds) => {
        const target = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target'));
        /**
         * The length of the run of points through a point, along one axis, where a touch lands on the control
         * @param control - The control
         * @param from - Its middle
         * @param from.x - Across
         * @param from.y - Down
         * @param axis - Along which
         * @returns Pixels
         */
        const run = (control: HTMLElement, from: { x: number; y: number }, axis: 'x' | 'y'): number => {
            const lands = (offset: number): boolean => {
                const hit = document.elementFromPoint(from.x + (axis === 'x' ? offset : 0), from.y + (axis === 'y' ? offset : 0));
                return hit !== null && control.contains(hit);
            };
            let [before, after] = [0, 0];
            while (before < target && lands(-before - 1)) { before++; }
            while (after < target && lands(after + 1)) { after++; }
            return before + after + 1;
        };
        return kinds.flatMap((kind) => {
            const control = [...document.querySelectorAll<HTMLElement>(kind)].find(element => element.getClientRects().length > 0);
            if (!control) { return [`${kind}: none shown`]; }
            const box = control.getBoundingClientRect();
            const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
            const [wide, tall] = [run(control, middle, 'x'), run(control, middle, 'y')];
            return wide >= target - 1 && tall >= target - 1 ? [] : [`${kind}: ${String(wide)} × ${String(tall)}`];
        });
    }, selectors);
}

/**
 * Touch each shown control that reaches (.touch-reach) just inside a finger's height above and
 * below its middle: the touch must land on that control, not beside it or on another one
 * @param page - Page
 * @param selector - Selector for the controls to check
 * @returns The controls checked (id or class) and the touches that missed
 */
function reachMisses(page: Page, selector = '.touch-reach'): Promise<{ checked: string[]; misses: string[] }> {
    return page.evaluate((query) => {
        const reach = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target')) / 2 - 1;
        const shown = [...document.querySelectorAll<HTMLElement>(query)].filter(control => control.getClientRects().length > 0);
        const missesOf = (control: HTMLElement, name: string): string[] => {
            const box = control.getBoundingClientRect();
            const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
            const misses = [-reach, reach].map(dy => [dy, document.elementFromPoint(x, y + dy)] as const)
                .filter(([, hit]) => !hit || !control.contains(hit))
                .map(([dy, hit]) => `${name} at ${String(dy)}: ${hit?.id || hit?.className || 'nothing'}`);
            // Its reach is drawn from the control itself, which must be positioned
            return getComputedStyle(control).position === 'static' ? [...misses, `${name} is static`] : misses;
        };
        const named = shown.map(control => [control, control.id || control.className] as const);
        return { checked: named.map(([, name]) => name), misses: named.flatMap(([control, name]) => missesOf(control, name)) };
    }, selector);
}
