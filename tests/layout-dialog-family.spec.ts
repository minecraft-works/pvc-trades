/**
 * The dialogs are one family (ADR-036): the list dialogs take all the
 * height there is, like Opportunities; a row's own action (remove, the ★ that
 * stops watching, the stop's collected toggle) leads it; and on a touch
 * screen every control is a 44px target. Measured in the browser, not in
 * screenshots.
 */

import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

import { devices, type Locator, type Page } from '@playwright/test';

import { encodeShare } from '../src/cart/share-codec';
import { mockShopData, waitForTrades } from './helpers/app';
import { HISTORY_MAP_ART_ROUTE_PATTERN, SYNC_ROUTE_PATTERN, SYNC_URL } from './helpers/endpoints';
import { NAMED_SHULKER_FLIP_DATA } from './helpers/flip-mocks';
import { expect, test } from './helpers/global-setup';
import { setupMockRoutes, showAllTrades, VIEWPORT } from './helpers/layout-fixtures';
import { mockConfigRoute } from './helpers/test-config';

/** How to open a dialog with something in it */
interface DialogOpener {
    readonly name: string;
    readonly selector: string;
    readonly open: (page: Page) => Promise<void>;
}

const CART: DialogOpener = {
    name: 'Shopping Cart',
    selector: '#cart-dialog',
    open: async (page) => {
        await page.locator('.trade-row .add-to-cart-btn').first().click();
        await page.locator('#open-cart').click();
    },
};

const WATCHLIST: DialogOpener = {
    name: 'Watchlist',
    selector: '#favorites-dialog',
    open: async (page) => {
        await page.locator('.trade-row .favorite-star').first().click();
        await page.locator('#open-watchlist').click();
    },
};

const FLIPS: DialogOpener = {
    name: 'Opportunities (Round trips)',
    selector: '#flips-dialog',
    open: async (page) => {
        await page.locator('#open-flips').click();
        await page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' }).click();
    },
};

const RATES: DialogOpener = { name: 'Exchange Rates', selector: '#rates-dialog', open: async (page) => { await page.locator('#open-rates').click(); } };

/** The Map Art view (not a dialog, but its controls are the dialogs'): its tab works once the history Worker's updates load, so this one has the Worker */
const MAP_ART: DialogOpener = {
    name: 'Map Art',
    selector: '#map-art-page',
    open: async (page) => {
        await mockConfigRoute(page, { historyUrl: 'https://pvc-history.minecraft-works.workers.dev/' });
        await page.reload();
        await waitForTrades(page);
        await page.locator('#view-tab-map-art:enabled').click();
    },
};

/** The Map Art viewer: one photo opened large with its details, seen in a frame */
const MAP_ART_DETAILS: DialogOpener = {
    name: 'Map Art viewer',
    selector: '#map-art-dialog',
    open: async (page) => {
        const indices = new Uint8Array(16_384).fill(29 * 4 + 1);
        const hash = createHash('sha256').update(indices).digest('hex');
        const index = { v: 1, shops: [], pieces: [], gallery: [{ hash, name: 'Chess', places: [{ x: 1, y: 64, z: 1, world: 'overworld', at: 0 }], at: 0 }] };
        await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, route => route.fulfill(route.request().url().endsWith('/map-art')
            ? { headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(index) }
            : { headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/octet-stream', body: deflateRawSync(indices) }));
        await MAP_ART.open(page);
        await page.locator('.map-art-photo-open[aria-label="Chess"]').click();
    },
};

/** The arrange dialog of a trusted, paired browser: two maps, one placed on the grid */
const MAP_ART_ARRANGE: DialogOpener = {
    name: 'Map Art arrange',
    selector: '#map-art-arrange-dialog',
    open: async (page) => {
        const pictures = [29 * 4 + 1, 13 * 4 + 1].map(colour => new Uint8Array(16_384).fill(colour));
        const hashes = pictures.map(indices => createHash('sha256').update(indices).digest('hex'));
        const index = { v: 1, shops: [], pieces: [], gallery: hashes.map((hash, order) => ({ hash, name: `Chess ${String(order + 1)}`, places: [], at: 0 })) };
        await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, (route) => {
            const bytes = pictures[hashes.findIndex(hash => route.request().url().endsWith(hash))];
            return route.fulfill(bytes
                ? { headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/octet-stream', body: deflateRawSync(bytes) }
                : { headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(index) });
        });
        await mockConfigRoute(page, { historyUrl: 'https://pvc-history.minecraft-works.workers.dev/', syncUrl: SYNC_URL });
        await page.route(SYNC_ROUTE_PATTERN, route => route.fulfill({ status: 503 }));
        await page.evaluate(() => { localStorage.setItem('shop-trades-sync-device', JSON.stringify({ token: 'trusted-token', deviceId: 'browser' })); });
        await page.reload();
        await waitForTrades(page);
        await page.locator('#view-tab-map-art:enabled').click();
        await page.locator('.map-art-arrange-toggle').click();
        for (const card of await page.locator('.map-art-card-select').all()) { await card.click(); }
        await page.locator('.map-art-arrange-go').click();
        await page.locator('#map-art-arrange-dialog .map-art-arrange-map').first().click();
        await expect(page.locator('#map-art-arrange-dialog .map-art-arrange-cell--map')).toHaveCount(1);
    },
};

/**
 * The bulk buy dialog for an item in the shop data
 * @param item - What to type into Buying
 * @returns Opener
 */
function bulkBuy(item: string): DialogOpener {
    return {
        name: 'Buy in bulk',
        selector: '#bulk-dialog',
        open: async (page) => {
            await page.locator('#searchWant').fill(item);
            await page.locator('#bulk-search-want').click();
        },
    };
}

/** The list dialogs */
const LIST_DIALOGS: readonly DialogOpener[] = [FLIPS, CART, bulkBuy('Iron ingot'), RATES, WATCHLIST];

/** The copy dialog, over the cart: the route copied for chat in a browser that refuses the clipboard */
const COPY: DialogOpener = {
    name: 'Copy',
    selector: '#copy-dialog',
    open: async (page) => {
        await page.evaluate(() => {
            Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')), configurable: true });
        });
        await page.locator('.trade-row .add-to-cart-btn').first().click();
        await page.locator('#open-cart').click();
        await page.locator('#tab-navigate').click();
        await page.locator('#copy-route-chat').click();
    },
};

/**
 * The dialog's height as a share of the most a dialog may take (min(84dvh, 760px))
 * @param dialog - An open dialog
 * @returns 1 when it takes all of it
 */
async function heightShare(dialog: Locator): Promise<number> {
    return dialog.evaluate(element => element.getBoundingClientRect().height / Math.min(innerHeight * 0.84, 760));
}

/**
 * Where a row's leading action sits: its left edge from the row's, and whether it comes before the row's main part
 * @param row - A dialog row
 * @returns Offset in pixels and whether it leads
 */
async function leadingAction(row: Locator): Promise<{ readonly offset: number; readonly leads: boolean }> {
    return row.evaluate((element) => {
        const lead = element.querySelector(':scope > .dialog-row-lead');
        const main = element.querySelector(':scope > .dialog-row-main');
        if (!lead || !main) { return { offset: Number.NaN, leads: false }; }
        const leadBox = lead.getBoundingClientRect();
        // A main part laid out in its row's grid (display: contents) has no box of its own: its parts do
        const parts = main.getClientRects().length > 0 ? [main] : [...main.children];
        const mainLeft = Math.min(...parts.map(part => part.getBoundingClientRect().left));
        return { offset: leadBox.left - element.getBoundingClientRect().left, leads: element.firstElementChild === lead && leadBox.right <= mainLeft };
    });
}

/**
 * Whether a dialog's title, tabs and header buttons share one line and fit in the header
 * @param dialog - An open dialog
 * @returns 'one line', or what is off it
 */
async function headerLine(dialog: Locator): Promise<string> {
    return dialog.locator('.dialog-header').evaluate((header) => {
        // A title only screen readers read (the Opportunities dialog on a phone) leaves the line to the tabs
        const titleElement = header.querySelector<HTMLElement>('.dialog-title');
        const titleShown = titleElement !== null && titleElement.getBoundingClientRect().width > 1;
        const title = (titleShown ? titleElement : header.querySelector('[role="tablist"]'))?.getBoundingClientRect();
        const parts = [...header.querySelectorAll<HTMLElement>('[role="tab"], button:not([role="tab"])')].filter(part => part.offsetParent !== null);
        if (!title || parts.length === 0) { return 'no title or tabs'; }
        const middle = title.top + title.height / 2;
        const off = parts.filter((part) => { const box = part.getBoundingClientRect(); return box.top > middle || box.bottom < middle; });
        if (off.length > 0) { return `off the line: ${off.map(part => part.textContent.trim()).join(', ')}`; }
        const measured = [...header.querySelectorAll<HTMLElement>(titleShown ? '.dialog-title, [role="tab"]' : '[role="tab"]')];
        const cut = header.scrollWidth > header.clientWidth || measured.some(part => part.scrollWidth > part.clientWidth);
        return cut ? 'cut off' : 'one line';
    });
}

/** A tabbed dialog's header, read at a glance: the title, then the tabs, then its buttons */
const HEADER_WITH_TABS = '.dialog-header:has([role="tablist"])';

test.describe('Dialog family', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await showAllTrades(page);
    });

    test('the list dialogs all take the full height, and every dialog has the one width', async ({ page }) => {
        const widths = new Map<string, number>();
        const width = async (name: string, dialog: Locator): Promise<void> => {
            widths.set(name, await dialog.evaluate(element => Math.round(element.getBoundingClientRect().width)));
            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
        };
        for (const { name, selector, open } of LIST_DIALOGS) {
            await open(page);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();
            await expect(dialog).toHaveClass(/\bapp-dialog--tall\b/);
            await expect.poll(async () => heightShare(dialog), { message: name }).toBeCloseTo(1, 2);
            await width(name, dialog);
        }
        // The other dialogs' width is their frame's, whatever they hold (opening sync needs a sync server)
        for (const [name, selector] of [['Item details', '#trade-details-dialog'], ['Sync', '#sync-dialog']] as const) {
            widths.set(name, await page.locator(selector).evaluate((dialog) => {
                if (!(dialog instanceof HTMLDialogElement)) { return 0; }
                dialog.show();
                const box = Math.round(dialog.getBoundingClientRect().width);
                dialog.close();
                return box;
            }));
        }
        await COPY.open(page);
        await width(COPY.name, page.locator(COPY.selector));
        expect(new Set(widths.values()), JSON.stringify(Object.fromEntries(widths))).toEqual(new Set([900]));
    });

    test('a tabbed dialog\'s title and tabs share the header\'s line: the cart and the help', async ({ page }) => {
        await CART.open(page);
        const cart = page.locator('#cart-dialog');
        await expect.poll(async () => headerLine(cart)).toBe('one line');
        await page.keyboard.press('Escape');
        await expect(cart).toBeHidden();

        await page.locator('#open-help').click();
        await expect.poll(async () => headerLine(page.locator('#help-dialog'))).toBe('one line');
    });

    test('a row\'s own action leads it: the cart, the watchlist and the route alike', async ({ page }) => {
        await WATCHLIST.open(page);
        const watched = page.locator('#favorites-dialog .favorites-item:not(.favorites-item-add)').first();
        await expect(watched.locator('.remove-favorite')).toBeVisible();
        const star = await leadingAction(watched);
        await page.keyboard.press('Escape');

        await CART.open(page);
        const line = page.locator('#cart-dialog .cart-item').first();
        await expect(line.locator('.remove-btn')).toBeVisible();
        const remove = await leadingAction(line);

        await page.locator('#tab-navigate').click();
        const stop = page.locator('#nav-timeline .timeline-stop').first();
        await expect(stop.locator('.timeline-dot')).toBeVisible();
        const collected = await leadingAction(stop);

        for (const action of [star, remove, collected]) {
            expect(action.leads).toBe(true);
            expect(Math.abs(action.offset - remove.offset)).toBeLessThanOrEqual(1);
        }
    });
});

/** The shared controls, and the rows and row parts that are buttons */
const CONTROLS = [
    '.dialog-button', '.icon-button', '.dialog-close', '.dialog-stepper-button', '.dialog-segment', '.dialog-chip',
    '.dialog-input', '.dialog-tab', 'button.dialog-row', 'button.dialog-row-main', '.cheaper-cart-review',
].join(', ');

/** Controls that are only an icon: as wide as they are tall */
const SQUARE_CONTROLS = '.icon-button, .dialog-close, .dialog-stepper-button';

/** The smallest a touch target may be, less what rounding takes off */
const TOUCH_TARGET = 43.5;

/**
 * The visible controls in a dialog smaller than a touch target
 * @param dialog - An open dialog
 * @returns Each such control's class and size
 */
async function smallControls(dialog: Locator): Promise<string[]> {
    return dialog.evaluate((element, { controls, square, target }) => [...element.querySelectorAll(controls)]
        .filter(control => control.checkVisibility())
        .map(control => ({ control, box: control.getBoundingClientRect() }))
        .filter(({ control, box }) => box.height < target || (control.matches(square) && box.width < target))
        .map(({ control, box }) => `${control.className} ${String(Math.round(box.width))}x${String(Math.round(box.height))}`),
    { controls: CONTROLS, square: SQUARE_CONTROLS, target: TOUCH_TARGET });
}

/**
 * A trade of the shop data
 * @param gives - Amount and item type the shop gives
 * @param takes - Amount and item type it takes
 * @param enchant - Enchantments of what it gives
 * @returns Recipe
 */
function recipe(gives: readonly [number, string], takes: readonly [number, string], enchant?: Record<string, number>): Record<string, unknown> {
    return { resultItem: { type: gives[1], name: '', amount: gives[0], ...(enchant && { enchant }) }, item1: { type: takes[1], name: '', amount: takes[0] }, stock: 10 };
}

/**
 * A shop of its own owner, 300 blocks from the previous one
 * @param index - Its number
 * @param name - Shop name
 * @param recipes - Its trades
 * @returns Shop data entry
 */
function shop(index: number, name: string, recipes: Record<string, unknown>[]): Record<string, unknown> {
    return { shopName: name, shopOwner: `Owner ${String(index)}`, location: `${String(index * 300)}.0, 64.0, 0.0`, world: 'World', recipes };
}

/**
 * Shop data with something in every dialog: a cheaper farm for the same
 * golden carrots and sand (cheaper cart), an iron flip, an enchanted sword
 * (item details) and banks trading diamonds (exchange rates)
 */
const TOUCH_SHOP_DATA = {
    data: [
        shop(1, 'Farm 1', [recipe([64, 'GOLDEN_CARROT'], [64, 'EMERALD']), recipe([64, 'SAND'], [16, 'EMERALD'])]),
        shop(2, 'Farm 2', [recipe([64, 'GOLDEN_CARROT'], [32, 'EMERALD']), recipe([64, 'SAND'], [8, 'EMERALD'])]),
        shop(3, 'Iron Mine', [recipe([16, 'IRON_INGOT'], [1, 'EMERALD']), recipe([1, 'DIAMOND_SWORD'], [20, 'EMERALD'], { 'minecraft:sharpness': 5 })]),
        shop(4, 'Smithy', [recipe([1, 'EMERALD'], [8, 'IRON_INGOT'])]),
        ...[5, 6, 7].map(index => shop(index, `Bank ${String(index)}`, [recipe([1, 'DIAMOND'], [100, 'EMERALD']), recipe([90, 'EMERALD'], [1, 'DIAMOND'])])),
    ],
};

/** The trades of Farm 1, the dearer one */
const DEARER_FARM = '.trade-row:has([title*="Farm 1"]) .add-to-cart-btn';

/** Every dialog, and how to open it on a phone */
const ALL_DIALOGS: readonly DialogOpener[] = [
    FLIPS,
    RATES,
    MAP_ART,
    MAP_ART_DETAILS,
    MAP_ART_ARRANGE,
    WATCHLIST,
    bulkBuy('Golden carrot'),
    {
        name: 'Cart and cheaper cart',
        selector: '#cart-dialog',
        open: async (page) => {
            for (const button of await page.locator(DEARER_FARM).all()) { await button.click(); }
            await page.locator('#open-cart').click();
            await page.locator('.cheaper-cart-review').click();
            await expect(page.locator('.cheaper-swap-use').first()).toBeVisible();
        },
    },
    {
        name: 'Route',
        selector: '#cart-dialog',
        open: async (page) => {
            await page.locator(DEARER_FARM).first().click();
            await page.locator('#open-cart').click();
            await page.locator('#tab-navigate').click();
            await expect(page.locator('#nav-timeline .timeline-dot').first()).toBeVisible();
        },
    },
    {
        name: 'Shared cart',
        selector: '#cart-import-dialog',
        open: async (page) => {
            await page.locator(DEARER_FARM).first().click();
            const key = await page.locator('.trade-row .add-to-cart-btn').last().getAttribute('data-trade-key');
            const text = await encodeShare({ i: [[key ?? '', 2]] });
            await page.goto('about:blank');
            await page.goto(`./#cart=${text ?? ''}`);
            await expect(page.locator('#cart-import-dialog .cart-import-add')).toBeVisible();
        },
    },
    {
        name: 'Item details',
        selector: '#trade-details-dialog',
        open: async (page) => { await page.locator('.trade-row .result-name .info-icon').first().click(); },
    },
    { name: 'Help', selector: '#help-dialog', open: async (page) => { await page.locator('#open-help').click(); } },
    COPY,
];

test.describe('Round trips on a desktop', () => {
    test('a long step and its shop share one line, and the profit and "+ Cart" another', async ({ page }) => {
        await mockShopData(page, NAMED_SHULKER_FLIP_DATA);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForTrades(page);
        await FLIPS.open(page);

        const card = page.locator('#flips-dialog .flip-card').first();
        const step = card.locator('.flip-step').first();
        await expect(step.locator('.flip-step-text')).toHaveText('8 Diamond block → 1,728 Emerald block “Nestor\'s Emeralds” at Spring Cleaning');
        // The wide desktop dialog (ADR-036) gives the step room to stay on one line
        const dialog = await page.locator('#flips-dialog').boundingBox();
        expect(dialog?.width ?? 0).toBeGreaterThanOrEqual(600);
        // Fonts differ per OS (Linux's fallback for system-ui is wider than Segoe UI), so don't count
        // lines blindly: the step may only wrap when its text really needs more room than it gets
        const { lines, natural, width } = await step.locator('.flip-step-text').evaluate((node) => {
            const box = node.getBoundingClientRect();
            const clone = node.cloneNode(true) as HTMLElement;
            clone.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:auto';
            node.parentElement?.append(clone);
            const natural = clone.getBoundingClientRect().width;
            clone.remove();
            return { lines: Math.round(box.height / Number.parseFloat(getComputedStyle(node).lineHeight)), natural, width: box.width };
        });
        expect(lines === 1 || natural > width + 1, `wrapped to ${String(lines)} lines with ${String(Math.round(width))}px room for ${String(Math.round(natural))}px of text`).toBe(true);

        const [profit, add] = await Promise.all([card.locator('.flip-profit').boundingBox(), card.locator('.flip-add').boundingBox()]);
        const middle = (box: typeof profit): number => (box ? box.y + box.height / 2 : Number.NaN);
        expect(Math.abs(middle(profit) - middle(add))).toBeLessThanOrEqual(2);
    });
});

test.describe('Round trips on a phone', () => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

    test('a step shows its shop on a line of its own, and never splits what it gets', async ({ page }) => {
        await mockShopData(page, NAMED_SHULKER_FLIP_DATA);
        await page.goto('./');
        await waitForTrades(page);
        await FLIPS.open(page);

        const step = page.locator('#flips-dialog .flip-step').first();
        const [text, get, shop] = await Promise.all([
            step.locator('.flip-step-text').boundingBox(),
            step.locator('.trade-get').boundingBox(),
            step.locator('.flip-step-shop').boundingBox(),
        ]);
        expect(shop?.x).toBeCloseTo(text?.x ?? Number.NaN, 0);
        expect(shop?.y ?? 0).toBeGreaterThanOrEqual((get?.y ?? 0) + (get?.height ?? 0) - 1);
        // "1,728 Emerald block" moves to the next line whole rather than wrapping inside
        const lineHeight = await step.locator('.flip-step-text').evaluate(node => Number.parseFloat(getComputedStyle(node).lineHeight));
        expect(get?.height ?? 0).toBeLessThan(lineHeight * 1.5);
    });
});

test.describe('Dialog family on a touch screen', () => {
    // A phone: Playwright emulates the coarse pointer only for a mobile device (isMobile with touch)
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

    for (const { name, selector, open } of ALL_DIALOGS) {
        test(`${name}: every control is a 44px touch target`, async ({ page }) => {
            await mockShopData(page, TOUCH_SHOP_DATA);
            await page.goto('./');
            await waitForTrades(page);
            expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);

            await open(page);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();
            await expect(dialog.locator(CONTROLS).first()).toBeVisible();
            expect(await smallControls(dialog)).toEqual([]);
            if (await dialog.locator(HEADER_WITH_TABS).count() > 0) {
                await expect.poll(async () => headerLine(dialog)).toBe('one line');
            }
        });
    }
});
