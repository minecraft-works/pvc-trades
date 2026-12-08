/**
 * Tabbed dialogs (the help, the cart) follow a finger (dialogs/tab-swipe.ts,
 * ADR-036): on a touch screen a sideways swipe changes the tab, a short or a
 * vertical one does not, the panel still scrolls, and a mouse drag never
 * changes the tab. The slide is off in tests (ADR-003), so these check the
 * end state; the last ones turn it back on to check that reduced motion
 * switches at once.
 */

import type { Locator, Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const HELP = '#help-dialog';
const HELP_PANEL = `${HELP} [role="tabpanel"]:not([hidden])`;
const GHOST = '.tab-slide-ghost';

/** A point in viewport pixels */
interface Point {
    readonly x: number;
    readonly y: number;
}

const SHOP_DATA = {
    data: [{
        shopName: 'Shop', shopOwner: 'Owner', location: '100.0, 64.0, 200.0', world: 'world',
        recipes: [{ resultItem: { type: 'DIAMOND', name: '', amount: 1 }, item1: { type: 'EMERALD', name: '', amount: 5 }, stock: 10 }],
    }],
};

/**
 * Move a finger from one point to another in ten steps, as fast as the browser takes them
 * @param page - Page
 * @param from - Where the finger goes down
 * @param to - Where it lifts
 */
async function swipe(page: Page, from: Point, to: Point): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [from]);
    for (let step = 1; step <= 10; step++) {
        await touch('touchMove', [{ x: from.x + (to.x - from.x) * step / 10, y: from.y + (to.y - from.y) * step / 10 }]);
    }
    await touch('touchEnd', []);
    await cdp.detach();
}

/**
 * The middle of an element, and points a distance to its sides
 * @param element - Element
 * @returns Its middle
 */
async function middleOf(element: Locator): Promise<Point> {
    const box = await element.boundingBox();
    if (!box) { throw new Error('element not visible'); }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Swipe sideways across the middle of an element
 * @param page - Page
 * @param element - Element
 * @param distance - How far the finger moves to the right (negative: to the left, on to the next tab)
 */
async function swipeAcross(page: Page, element: Locator, distance: number): Promise<void> {
    const { x, y } = await middleOf(element);
    await swipe(page, { x: x - distance / 2, y }, { x: x + distance / 2, y });
}

/**
 * A tab of a dialog, by its name
 * @param page - Page
 * @param dialog - The dialog's selector
 * @param name - The tab's name
 * @returns The tab
 */
function tab(page: Page, dialog: string, name: string): Locator {
    return page.locator(dialog).getByRole('tab', { name, exact: true });
}

/**
 * Open the app and its help, and wait for its tabs to take swipes (loaded on demand)
 * @param page - Page
 */
async function openHelp(page: Page): Promise<void> {
    await mockShopData(page, SHOP_DATA);
    await openApp(page);
    await page.locator('#open-help').dispatchEvent('click');
    await expect(page.locator(HELP_PANEL)).toBeVisible();
    await expect(page.locator('#help-content')).toHaveClass(/tab-slide-host/);
}

test.describe('Swiping between tabs on a phone', () => {
    test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

    test('a sideways swipe on the help changes the tab, and back', async ({ page }) => {
        await openHelp(page);
        const panel = page.locator(HELP_PANEL);

        await swipeAcross(page, panel, -240);
        await expect(tab(page, HELP, 'Search')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#help-panel-search')).toBeVisible();
        await expect(page.locator('#help-panel-table')).toBeHidden();
        // The same tab change as the arrow keys: the new tab has the focus, and nothing is left beside the panel
        await expect(tab(page, HELP, 'Search')).toBeFocused();
        await expect(page.locator(GHOST)).toHaveCount(0);

        await swipeAcross(page, panel, 240);
        await expect(tab(page, HELP, 'Table')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#help-panel-table')).toBeVisible();
        await expect(page.locator(GHOST)).toHaveCount(0);
        await expect(panel).toHaveCSS('transform', 'none');
    });

    test('a short swipe, a swipe past the first tab or a vertical one leaves the tab, and the panel still scrolls', async ({ page }) => {
        await openHelp(page);
        const panel = page.locator(HELP_PANEL);
        const table = tab(page, HELP, 'Table');

        await swipeAcross(page, panel, -24);
        await expect(table).toHaveAttribute('aria-selected', 'true');
        await swipeAcross(page, panel, 240);
        await expect(table).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator(GHOST)).toHaveCount(0);
        await expect(panel).toHaveCSS('transform', 'none');

        const { x, y } = await middleOf(panel);
        await swipe(page, { x: x + 20, y: y + 150 }, { x, y: y - 150 });
        await expect.poll(() => panel.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
        await expect(table).toHaveAttribute('aria-selected', 'true');
    });

    test('a mouse drag never changes the tab, and the arrow keys still do', async ({ page }) => {
        await openHelp(page);
        const { x, y } = await middleOf(page.locator(HELP_PANEL));
        await page.mouse.move(x + 120, y);
        await page.mouse.down();
        await page.mouse.move(x - 120, y, { steps: 10 });
        await page.mouse.up();
        await expect(tab(page, HELP, 'Table')).toHaveAttribute('aria-selected', 'true');

        await tab(page, HELP, 'Table').focus();
        await page.keyboard.press('ArrowRight');
        await expect(tab(page, HELP, 'Search')).toHaveAttribute('aria-selected', 'true');
        await expect(tab(page, HELP, 'Search')).toBeFocused();
    });

    test('a sideways swipe on the cart changes between Cart and Route', async ({ page }) => {
        await mockShopData(page, SHOP_DATA);
        await openApp(page);
        await page.locator('#open-cart').dispatchEvent('click');
        const body = page.locator('#cart-dialog .cart-content');
        await expect(body).toHaveClass(/tab-slide-host/);
        await expect(tab(page, '#cart-dialog', 'Cart')).toHaveAttribute('aria-selected', 'true');

        await swipeAcross(page, body, -240);
        await expect(tab(page, '#cart-dialog', 'Route')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#tab-content-navigate')).toBeVisible();
        await expect(page.locator('#tab-content-cart')).toBeHidden();

        await swipeAcross(page, body, 240);
        await expect(tab(page, '#cart-dialog', 'Cart')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#tab-content-cart')).toBeVisible();
        await expect(page.locator(GHOST)).toHaveCount(0);
    });
});

/**
 * Click a help tab and count, before anything is drawn, the panels left showing beside the selected one
 * @param page - Page
 * @param id - The tab's id
 * @returns How many panels slide
 */
function clickAndCountSliding(page: Page, id: string): Promise<number> {
    return page.evaluate((tabId) => {
        document.querySelector<HTMLElement>(`#${tabId}`)?.click();
        // After the tabs' observer, which runs in the microtask the click queued
        return new Promise<number>((resolve) => {
            queueMicrotask(() => { resolve(document.querySelectorAll('.tab-slide-ghost').length); });
        });
    }, id);
}

test.describe('The tab slide', () => {
    test.beforeEach(async ({ page }) => {
        await openHelp(page);
        // Turn the slide back on (tests turn it off, ADR-003)
        await page.evaluate(() => { Reflect.set(globalThis, '__animationsDisabled', false); });
    });

    test('slides the old panel out, then leaves only the new one', async ({ page }) => {
        expect(await clickAndCountSliding(page, 'help-tab-search')).toBe(1);
        await expect(page.locator(GHOST)).toHaveCount(0);
        await expect(page.locator('#help-panel-table')).toBeHidden();
        await expect(page.locator('#help-panel-search')).toBeVisible();
    });

    test('switches at once with reduced motion', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        expect(await clickAndCountSliding(page, 'help-tab-search')).toBe(0);
        await expect(page.locator('#help-panel-table')).toBeHidden();
        await expect(page.locator('#help-panel-search')).toBeVisible();
    });
});
