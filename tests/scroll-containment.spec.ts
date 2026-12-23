/**
 * Popups contain their scroll: scrolling past the end of a dialog or menu,
 * or on a modal's backdrop, never scrolls the trade table behind it (the
 * window), and closing a dialog leaves the table where it was.
 */

import type { Locator, Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';
import { type LeafletWindow, waitForShopMap } from './helpers/layout-fixtures';

const PAGE_SCROLL = 1200;
const HELP_DIALOG = '#help-dialog';
const HELP_BODY = `${HELP_DIALOG} .dialog-body:not([hidden])`;
const WANT_MENU = '#searchWant-suggestions';
const ITEMS = ['DIAMOND', 'IRON_INGOT', 'GOLD_INGOT', 'OAK_LOG', 'COBBLESTONE', 'BEEF', 'ARROW', 'BREAD'];

/** Enough trades for the page to scroll well past PAGE_SCROLL on any viewport */
const SHOP_DATA = {
    data: Array.from({ length: 300 }, (_, index) => ({
        shopName: `Shop ${String(index)}`,
        shopOwner: `Owner${String(index % 20)}`,
        location: `${String(index * 10)}.0, 69.0, ${String(index * 5)}.0`,
        world: 'world',
        recipes: [{
            resultItem: { type: ITEMS[index % ITEMS.length], name: '', amount: (index % 10) + 1 },
            item1: { type: 'EMERALD', name: '', amount: (index % 20) + 1 },
            stock: (index % 50) + 1,
        }],
    })),
};

/**
 * The window's scroll position, once the frames that scrolls land in have been drawn
 * @param page - Page
 * @returns scrollY
 */
const scrollY = (page: Page): Promise<number> => page.evaluate(() => new Promise<number>((resolve) => {
    requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(globalThis.scrollY); }); });
}));
const scrollTop = (element: Locator): Promise<number> => element.evaluate(node => node.scrollTop);

/**
 * Where an element's top is in the window
 * @param element - Element
 * @returns Its top, or undefined while it isn't shown
 */
async function topOf(element: Locator): Promise<number | undefined> {
    const box = await element.boundingBox();
    return box?.y;
}

/**
 * Open the app and scroll the trade table (the window) down, then a little up:
 * the search comes back at the window's top, its buttons at hand
 * @param page - Page
 * @param top - Scroll position
 */
async function openScrolledApp(page: Page, top = PAGE_SCROLL): Promise<void> {
    await mockShopData(page, SHOP_DATA);
    await openApp(page);
    const root = page.locator('html');
    // The search follows the scroll once its code is in
    await expect(root).toHaveAttribute('data-top-bar', /./u);
    if (top === 0) { return; }
    // Each scroll in a frame of its own: the bar follows a frame's scroll
    const scrollTo = (y: number): Promise<void> => page.evaluate(async (to) => {
        globalThis.scrollTo(0, to);
        await new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(resolve); }); });
    }, y);
    await scrollTo(top + 40);
    await scrollTo(top);
    await expect(root).toHaveAttribute('data-top-bar', 'shown');
    await expect.poll(() => scrollY(page)).toBe(top);
}

/**
 * Click, or tap, an element where it is: locator.click() would first scroll
 * the page to bring a sticky element "into view".
 * @param page - Page
 * @param target - Element in view
 * @param touch - Tap instead of clicking
 */
async function pressInPlace(page: Page, target: Locator, touch = false): Promise<void> {
    const box = await target.boundingBox();
    if (!box) { throw new Error('target not visible'); }
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

/**
 * Scroll an element to its end; it must have more content than fits.
 * @param scroller - Scrolling element
 * @returns Its scrollTop at the end
 */
async function scrollToEnd(scroller: Locator): Promise<number> {
    const end = await scroller.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        return node.scrollTop;
    });
    expect(end, 'the popup has more content than fits').toBeGreaterThan(0);
    return end;
}

/**
 * Wheel down over an element that is at its end, then a little up: once the
 * element has moved up, the browser has handled the first wheel too.
 * @param page - Page
 * @param scroller - Scrolling element, at its end
 * @param end - Its scrollTop at the end
 */
async function wheelPastEnd(page: Page, scroller: Locator, end: number): Promise<void> {
    const box = await scroller.boundingBox();
    if (!box) { throw new Error('scroller not visible'); }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 800);
    await page.mouse.wheel(0, -100);
    await expect.poll(() => scrollTop(scroller)).toBeLessThan(end);
}

/**
 * Swipe a finger from a point, in ten steps.
 * @param page - Page
 * @param from - Where the finger starts, in viewport pixels
 * @param from.x - X
 * @param from.y - Y
 * @param distance - How far it moves down (negative: up, which scrolls down the content)
 */
async function swipe(page: Page, from: { x: number; y: number }, distance: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: points,
    });
    await touch('touchStart', [from]);
    for (let step = 1; step <= 10; step++) {
        await touch('touchMove', [{ x: from.x, y: from.y + distance * step / 10 }]);
    }
    await touch('touchEnd', []);
    await cdp.detach();
}

/**
 * Swipe up on an element that is at its end (or from another point, such as
 * the backdrop), then a little down on it: once it has moved back, the
 * browser has handled the first swipe too.
 * @param page - Page
 * @param scroller - Scrolling element, at its end
 * @param end - Its scrollTop at the end
 * @param from - Where the first swipe starts, if not on the element
 * @param from.x - X
 * @param from.y - Y
 */
async function swipePastEnd(page: Page, scroller: Locator, end: number, from?: { x: number; y: number }): Promise<void> {
    const box = await scroller.boundingBox();
    if (!box) { throw new Error('scroller not visible'); }
    const x = box.x + box.width / 2;
    await swipe(page, from ?? { x, y: box.y + box.height * 0.75 }, -300);
    await swipe(page, { x, y: box.y + box.height * 0.25 }, 100);
    await expect.poll(() => scrollTop(scroller)).toBeLessThan(end);
}

/**
 * Open the help dialog with its button.
 * @param page - Page
 * @param inPlace - Click the button where it is; otherwise send it a click
 *   event, as a phone's page has scrolled the button away (the ? key's job)
 * @returns The visible panel, which scrolls
 */
async function openHelp(page: Page, inPlace = true): Promise<Locator> {
    const button = page.locator('#open-help');
    await (inPlace ? pressInPlace(page, button) : button.dispatchEvent('click'));
    const body = page.locator(HELP_BODY);
    await expect(body).toBeVisible();
    return body;
}

test.describe('Scroll containment on a desktop', () => {
    test.use({ viewport: { width: 1280, height: 600 } });

    test.beforeEach(async ({ page }) => {
        await openScrolledApp(page);
    });

    test('wheeling past the end of a dialog, or on its backdrop, leaves the trade table where it was', async ({ page }) => {
        const layoutWidth = await page.evaluate(() => document.documentElement.clientWidth);
        const body = await openHelp(page);
        // The page's scrollbar gutter stays, so nothing shifts sideways while the page is locked
        expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(layoutWidth);

        await wheelPastEnd(page, body, await scrollToEnd(body));
        expect(await scrollY(page)).toBe(PAGE_SCROLL);

        // The backdrop, left of the dialog; then a wheel up in the dialog shows both were handled
        const end = await scrollToEnd(body);
        await page.mouse.move(40, 300);
        await page.mouse.wheel(0, 800);
        await page.mouse.move(640, 300);
        await page.mouse.wheel(0, -100);
        await expect.poll(() => scrollTop(body)).toBeLessThan(end);
        expect(await scrollY(page)).toBe(PAGE_SCROLL);

        await page.keyboard.press('Escape');
        await expect(page.locator(HELP_DIALOG)).toBeHidden();
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
    });

    test('the page keys scroll a dialog but not the trade table behind it', async ({ page }) => {
        const body = await openHelp(page);
        await expect(body).toBeFocused();
        await page.keyboard.press('PageDown');
        await expect.poll(() => scrollTop(body)).toBeGreaterThan(0);

        const end = await scrollToEnd(body);
        await page.keyboard.press('PageDown');
        await page.keyboard.press('Space');
        await page.keyboard.press('ArrowUp');
        await expect.poll(() => scrollTop(body)).toBeLessThan(end);
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
    });

    test('wheeling on the Map view zooms the map, not the page, and the trades come back where they were', async ({ page }) => {
        const cells = page.locator('.trade-row .distance');
        const index = await cells.evaluateAll(nodes => nodes.findIndex((node) => {
            const { top, bottom } = node.getBoundingClientRect();
            return top > 200 && bottom < innerHeight - 20;
        }));
        expect(index).toBeGreaterThanOrEqual(0);
        await pressInPlace(page, cells.nth(index));
        await expect(page.locator('#map-dialog')).toBeVisible();
        await waitForShopMap(page);
        const zoom = () => page.evaluate(() => (globalThis as unknown as LeafletWindow).__leafletMap.getZoom());
        const zoomBefore = await zoom();
        const mapScroll = await scrollY(page);

        const box = await page.locator('#map-dialog').boundingBox();
        if (!box) { throw new Error('map not visible'); }
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -300);
        await expect.poll(zoom).toBeGreaterThan(zoomBefore);
        expect(await scrollY(page)).toBe(mapScroll);

        await page.keyboard.press('Escape');
        await expect(page.locator('#map-dialog')).toBeHidden();
        await expect.poll(() => scrollY(page)).toBe(PAGE_SCROLL);
    });
});

test.describe('Scroll containment of a menu on a short desktop window', () => {
    // Short enough for the field menu to scroll
    test.use({ viewport: { width: 1280, height: 400 } });

    test('wheeling past the end of the search menu leaves the trade table where it was', async ({ page }) => {
        await openScrolledApp(page);
        await pressInPlace(page, page.locator('#searchWant'));
        const menu = page.locator(WANT_MENU);
        await expect(menu).toBeVisible();

        await wheelPastEnd(page, menu, await scrollToEnd(menu));
        await expect(menu).toBeVisible();
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
    });

    test('wheeling on the page beside the search menu moves neither the trade table nor the menu', async ({ page }) => {
        await openScrolledApp(page);
        await pressInPlace(page, page.locator('#searchWant'));
        const menu = page.locator(WANT_MENU);
        await expect(menu).toBeVisible();
        const menuTop = await topOf(menu);

        // Right of the menu, over the trades; then a wheel up in the menu shows both were handled
        const end = await scrollToEnd(menu);
        await page.mouse.move(1200, 350);
        await page.mouse.wheel(0, 800);
        const box = await menu.boundingBox();
        if (!box) { throw new Error('menu not visible'); }
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -100);
        await expect.poll(() => scrollTop(menu)).toBeLessThan(end);
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
        expect(await topOf(menu)).toBe(menuTop);
    });
});

test.describe('Scroll containment on a phone', () => {
    test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

    test('swiping past the end of a dialog, or on its backdrop, leaves the trade table where it was', async ({ page }) => {
        await openScrolledApp(page);
        const body = await openHelp(page, false);

        await swipePastEnd(page, body, await scrollToEnd(body));
        expect(await scrollY(page)).toBe(PAGE_SCROLL);

        // The backdrop below the dialog
        const dialogBox = await page.locator(HELP_DIALOG).boundingBox();
        if (!dialogBox) { throw new Error('help not visible'); }
        const backdrop = { x: 195, y: (dialogBox.y + dialogBox.height + 700) / 2 };
        await swipePastEnd(page, body, await scrollToEnd(body), backdrop);
        await expect(page.locator(HELP_DIALOG)).toBeVisible();
        expect(await scrollY(page)).toBe(PAGE_SCROLL);

        // A tap now would only stop the fling of the last swipe
        await page.locator('#close-help').click();
        await expect(page.locator(HELP_DIALOG)).toBeHidden();
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
    });

    test('swiping on the dimmed page behind the search menu moves neither the trade table nor the menu', async ({ page }) => {
        await openScrolledApp(page);
        await pressInPlace(page, page.locator('#searchWant'), true);
        const menu = page.locator(WANT_MENU);
        await expect(menu).toBeVisible();
        const menuTop = await topOf(menu);

        // Between the menu's foot and the bar that closes it
        const menuBox = await menu.boundingBox();
        const barBox = await page.locator('.search-menu-done').boundingBox();
        if (!menuBox || !barBox) { throw new Error('menu or bar not visible'); }
        await swipe(page, { x: 195, y: (menuBox.y + menuBox.height + barBox.y) / 2 }, -200);
        await expect(menu).toBeVisible();
        expect(await scrollY(page)).toBe(PAGE_SCROLL);
        expect(await topOf(menu)).toBe(menuTop);
    });
});

test.describe('Scroll containment of a menu on a phone with its keyboard up', () => {
    // Short enough for the field menu to scroll
    test.use({ viewport: { width: 390, height: 420 }, hasTouch: true, isMobile: true });

    test('swiping past the end of the search menu leaves the trade table where it was', async ({ page }) => {
        // At the top, where the search field is
        await openScrolledApp(page, 0);
        await pressInPlace(page, page.locator('#searchWant'), true);
        const menu = page.locator(WANT_MENU);
        await expect(menu).toBeVisible();
        const before = await scrollY(page);

        await swipePastEnd(page, menu, await scrollToEnd(menu));
        await expect(menu).toBeVisible();
        expect(await scrollY(page)).toBe(before);
    });
});
