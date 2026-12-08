/**
 * Tabbed dialogs (the help, the cart) follow a finger (dialogs/tab-swipe.ts,
 * ADR-036): on a touch screen a sideways swipe changes the tab, a short or a
 * vertical one does not, the panel still scrolls, and a mouse drag never
 * changes the tab. A scroll that drifts sideways never drags a panel, and
 * however a gesture ends (cancelled, its element drawn again) the panels go
 * back. The slide is off in tests (ADR-003), so these check the end state;
 * the last ones turn it back on to check that reduced motion switches at once.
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

/** Enough shops for a Route tab that scrolls on a phone */
const MANY_SHOPS = {
    data: Array.from({ length: 16 }, (_, index) => ({
        shopName: `Shop ${String(index)}`, shopOwner: 'Owner', location: `${String(index * 37 - 200)}.0, 64.0, ${String(index * 53 - 300)}.0`, world: 'world',
        recipes: [{ resultItem: { type: 'DIAMOND', name: '', amount: 1 }, item1: { type: 'EMERALD', name: '', amount: index + 1 }, stock: 10 }],
    })),
};

/** A finger on the touch screen, through the DevTools protocol so that the browser scrolls (or not) as it would */
interface Finger {
    /** Move to a point */
    readonly move: (to: Point) => Promise<void>;
    /** Lift the finger */
    readonly lift: () => Promise<void>;
    /** The system takes the touch away */
    readonly cancel: () => Promise<void>;
}

/**
 * Put a finger down
 * @param page - Page
 * @param at - Where
 * @returns The finger
 */
async function touchDown(page: Page, at: Point): Promise<Finger> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    const end = async (type: 'touchEnd' | 'touchCancel') => {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
        await cdp.detach();
    };
    return {
        move: async (to) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] }); },
        lift: () => end('touchEnd'),
        cancel: () => end('touchCancel'),
    };
}

/**
 * Move a finger from one point to another in ten steps, as fast as the browser takes them
 * @param page - Page
 * @param from - Where the finger goes down
 * @param to - Where it lifts
 */
async function swipe(page: Page, from: Point, to: Point): Promise<void> {
    const finger = await touchDown(page, from);
    for (let step = 1; step <= 10; step++) {
        await finger.move({ x: from.x + (to.x - from.x) * step / 10, y: from.y + (to.y - from.y) * step / 10 });
    }
    await finger.lift();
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

const CART = '#cart-dialog';
const CART_BODY = `${CART} .cart-content`;

/**
 * Open the cart on its Route tab, with enough stops that it scrolls
 * @param page - Page
 * @returns Where a finger goes down to scroll it: low on the stops, in the middle
 */
async function openLongRoute(page: Page): Promise<Point> {
    await mockShopData(page, MANY_SHOPS);
    await openApp(page);
    const adds = page.locator('.add-to-cart-btn');
    await expect(adds.first()).toBeAttached();
    for (const add of await adds.all()) { await add.dispatchEvent('click'); }
    await page.locator('#open-cart').dispatchEvent('click');
    const body = page.locator(CART_BODY);
    await expect(body).toHaveClass(/tab-slide-host/);
    await tab(page, CART, 'Route').dispatchEvent('click');
    await expect(page.locator('#tab-content-navigate')).toBeVisible();
    await expect.poll(() => body.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(200);
    const box = await body.boundingBox();
    if (!box) { throw new Error('cart body not visible'); }
    return { x: box.x + box.width / 2, y: box.y + box.height * 0.75 };
}

/**
 * Check that the Route tab is still selected and alone, where it belongs: nothing dragged or left beside it
 * @param page - Page
 */
async function expectRouteInPlace(page: Page): Promise<void> {
    await expect(tab(page, CART, 'Route')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#tab-content-navigate')).toHaveCSS('transform', 'none');
    await expect(page.locator('#tab-content-cart')).toBeHidden();
    await expect(page.locator(`${CART} [role="tabpanel"][style*="transform"]`)).toHaveCount(0);
    await expect(page.locator(GHOST)).toHaveCount(0);
}

/**
 * The cart body's scroll position
 * @param page - Page
 * @returns Its scrollTop
 */
function scrollTop(page: Page): Promise<number> {
    return page.locator(CART_BODY).evaluate(node => node.scrollTop);
}

/**
 * Scroll up with the finger drifting 20 px to the right, more sideways than up at first: the browser then leaves
 * the whole gesture to the page (`touch-action: pan-y`), as a phone does with a thumb's drift
 * @param page - Page
 * @param from - Where the finger goes down
 * @returns The finger, still down
 */
async function driftThenScroll(page: Page, from: Point): Promise<Finger> {
    const finger = await touchDown(page, from);
    for (const [dx, dy] of [[6, -3], [12, -6], [17, -10]] as const) { await finger.move({ x: from.x + dx, y: from.y + dy }); }
    for (let step = 1; step <= 8; step++) { await finger.move({ x: from.x + 17 + step * 0.4, y: from.y - 10 - step * 25 }); }
    return finger;
}

test.describe('Scrolling a tab on a phone', () => {
    test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

    test('a vertical scroll of the Route tab scrolls it, and leaves the tab', async ({ page }) => {
        const { x, y } = await openLongRoute(page);
        await swipe(page, { x, y }, { x: x + 15, y: y - 250 });
        await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
        await expectRouteInPlace(page);
    });

    test('a scroll that drifts sideways at first never drags the panel, and still scrolls', async ({ page }) => {
        const { x, y } = await openLongRoute(page);
        const finger = await driftThenScroll(page, { x, y });
        await expectRouteInPlace(page);
        await finger.lift();
        await expectRouteInPlace(page);
        await expect.poll(() => scrollTop(page)).toBeGreaterThan(100);
    });

    test('a scroll with sideways drift that the system cancels leaves nothing out of place', async ({ page }) => {
        const { x, y } = await openLongRoute(page);
        const finger = await driftThenScroll(page, { x, y });
        await expectRouteInPlace(page);
        await finger.cancel();
        await expectRouteInPlace(page);
    });

    test('a swipe springs back when the system cancels it, or the row under the finger is drawn again', async ({ page }) => {
        const { x, y } = await openLongRoute(page);
        const panel = page.locator('#tab-content-navigate');
        const cancelled = await touchDown(page, { x, y });
        await cancelled.move({ x: x + 30, y });
        await cancelled.move({ x: x + 60, y });
        await expect(panel).not.toHaveCSS('transform', 'none');
        await cancelled.cancel();
        await expectRouteInPlace(page);

        const redrawn = await touchDown(page, { x, y });
        await redrawn.move({ x: x + 30, y });
        await redrawn.move({ x: x + 60, y });
        await expect(panel).not.toHaveCSS('transform', 'none');
        // The stops drawn anew, as a change of the cart does: the finger's element is gone
        await panel.locator('.timeline-stop').first().evaluate((stop) => {
            const list = stop.parentElement;
            list?.replaceChildren(...[...list.children].map(child => child.cloneNode(true)));
        });
        const tabs = await middleOf(page.locator(`${CART} [role="tablist"]`));
        await redrawn.move({ x: x + 60, y: tabs.y });
        await redrawn.lift();
        await expectRouteInPlace(page);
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
