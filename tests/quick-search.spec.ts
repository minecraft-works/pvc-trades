/**
 * Fast-probing helpers: the field menus (lenses, filters), scope pills,
 * exact-match queries, autocomplete, URL history and the
 * "+" key on result rows.
 */

import type { Page } from '@playwright/test';

import { QUICK_SEARCH } from '../src/constants/thresholds';
import { mockShopData, openApp as openAppAt } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const ROW = '.trade-row';
const WANT = '#searchWant';
const GIVE = '#searchGive';
const WANT_MENU = '#searchWant-suggestions';
const EMERALD_TYPE = 'EMERALD';

const pill = (id: string): string => `#scope-pills [data-pill="${id}"]`;

/**
 * Click a field and tick one of the filter rows in its menu.
 * @param page - Page
 * @param label - Filter row text
 */
async function turnOnInMenu(page: Page, label: string): Promise<void> {
    await page.locator(WANT).click();
    await page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: label }).click();
    await page.keyboard.press('Escape');
}

function recipe(resultType: string, resultAmount: number, costType: string, costAmount: number, stock = 5) {
    return {
        resultItem: { type: resultType, name: '', amount: resultAmount },
        item1: { type: costType, name: '', amount: costAmount },
        stock,
    };
}

/**
 * 3 diamonds for one shulker box with 27 stacks of `content`.
 * @param content - Item name filling the shulker box
 * @returns Raw recipe in data.json shape
 */
function diamondsForShulkerOf(content: string) {
    return {
        resultItem: { type: 'DIAMOND', name: '', amount: 3 },
        item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: Array.from({ length: 27 }, () => `- 64x ${content}`) },
        stock: 41,
    };
}

/**
 * A shulker box of enchanted books that the seller named, for 8 diamonds.
 * @param name - Name the seller gave the box
 * @returns Raw recipe in data.json shape
 */
function bookBox(name: string) {
    return {
        resultItem: { type: 'SHULKER_BOX', name, amount: 1, lore: Array.from({ length: 27 }, () => '- 1x ENCHANTED_BOOK') },
        item1: { type: 'DIAMOND', name: '', amount: 8 },
        stock: 2,
    };
}

/**
 * A bundle of map art that the seller named
 * @param name - Name the seller gave the bundle
 * @param diamonds - Price in diamonds
 * @returns Raw recipe in data.json shape
 */
function artBundle(name: string, diamonds: number) {
    return { resultItem: { type: 'BUNDLE', name, amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: diamonds }, stock: 1 };
}

/**
 * Three shops far apart. Cooked beef for emeralds is sold at 2, 4 and 3
 * emeralds: the median is 3, nudged a little towards the price graph (which
 * also sees the beef for diamonds), so the cheapest offer is −38% (ADR-037).
 */
const SHOP_DATA = {
    data: [
        {
            location: '0.0, 64.0, 0.0', world: 'world', recipes: [
                recipe('COOKED_BEEF', 1, EMERALD_TYPE, 2),
                recipe('DIAMOND', 1, 'EMERALD_BLOCK', 10),
                recipe('SAND', 16, EMERALD_TYPE, 1),
            ],
        },
        {
            location: '1000.0, 64.0, 0.0', world: 'world', recipes: [
                recipe('COOKED_BEEF', 1, EMERALD_TYPE, 4),
                recipe('COOKED_BEEF', 1, 'DIAMOND', 1, 3),
            ],
        },
        {
            location: '2000.0, 64.0, 0.0', world: 'world', recipes: [
                recipe('COOKED_BEEF', 1, EMERALD_TYPE, 3),
                recipe('IRON_INGOT', 1, 'EMERALD_BLOCK', 1),
            ],
        },
    ],
};

async function openApp(page: Page, query = '', data: unknown = SHOP_DATA): Promise<void> {
    await mockShopData(page, data);
    await openAppAt(page, query);
}

async function resultNames(page: Page): Promise<string[]> {
    const names = await page.locator(`${ROW} .result-name`).allTextContents();
    return names.map(name => name.replace('ℹ', '').trim());
}

test.describe('Trade filters', () => {
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('deals only keeps trades at least 75% below market', async ({ page }) => {
        // Beef from four independent shops: a 1-stock steal at 1 emerald alongside stocked 8-emerald shops (reasonable price 8)
        const offers = [[1, 1], [8, 10], [8, 10], [8, 10]] as const;
        await openApp(page, '', {
            data: offers.map(([price, stock], index) => ({
                location: `${index * 1000}.0, 64.0, 0.0`, world: 'world', shopOwner: `Owner${index}`,
                recipes: [{ ...recipe('COOKED_BEEF', 1, EMERALD_TYPE, price), stock }],
            })),
        });
        await turnOnInMenu(page, 'Deals');
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(page.locator(`${ROW} .dev`)).toHaveText(['−77%']);
        await expect(page).toHaveURL(/[?&]filters=deals/);

        await page.keyboard.press('Alt+Digit1');
        await expect(page.locator(ROW)).toHaveCount(4);
        await expect(page.locator('#scope-pills')).toBeHidden();
    });

    test('best per item keeps only the cheapest offer for each item', async ({ page }) => {
        await page.keyboard.press('Alt+Digit2');
        await expect(page.locator(pill('filter-best'))).toContainText('Best per item');
        const names = await resultNames(page);
        expect(names).toHaveLength(4);
        expect(new Set(names).size).toBe(4);
        const beefRow = page.locator(ROW).filter({ hasText: 'Cooked beef' });
        await expect(beefRow.locator('.dev')).toHaveText('−11%');
    });

    test('the Paying menu only offers categories and biomes, straight away', async ({ page }) => {
        await page.locator(GIVE).click();
        const menu = page.locator('#searchGive-suggestions');
        await expect(menu.locator('.search-suggestion-heading')).toHaveText(['Categories', 'Browse by']);
        await expect(menu.locator('.search-suggestion-toggle')).toHaveCount(0);
        await expect(menu.locator('.search-suggestion-submenu')).toHaveText([/^Biomes/]);

        await menu.locator('.search-suggestion-action', { hasText: 'Ores & Minerals' }).click();
        await expect(page.locator(pill('lens-pay'))).toContainText('paying with Ores & Minerals');
    });

    test('on a phone both menus span the whole search card', async ({ page }) => {
        await page.setViewportSize({ width: 412, height: 800 });
        const card = await page.locator('.search-box').boundingBox();
        for (const [field, menu] of [[WANT, WANT_MENU], [GIVE, '#searchGive-suggestions']] as const) {
            await page.locator(field).click();
            // The menus load on demand: measure once this one is open
            await expect(page.locator(menu)).toBeVisible();
            const box = await page.locator(menu).boundingBox();
            expect(box?.x).toBeCloseTo(card?.x ?? Number.NaN, 0);
            expect(box?.width).toBeCloseTo(card?.width ?? Number.NaN, 0);
            await page.keyboard.press('Escape');
        }
    });

    test('on a phone the open menu stays above the on-screen keyboard', async ({ page }) => {
        await page.setViewportSize({ width: 412, height: 800 });
        // The keyboard only shrinks the visual viewport: stand in for it
        await page.addInitScript(() => {
            const viewport = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0 });
            Object.defineProperty(globalThis, 'visualViewport', { value: viewport });
            Object.assign(globalThis, {
                showKeyboard: (height: number) => {
                    viewport.height = innerHeight - height;
                    viewport.dispatchEvent(new Event('resize'));
                },
            });
        });
        await openApp(page);

        await page.locator(WANT).click();
        await page.evaluate(() => { (globalThis as unknown as { showKeyboard: (height: number) => void }).showKeyboard(400); });
        await expect.poll(async () => {
            const menu = await page.locator(WANT_MENU).boundingBox();
            return (menu?.y ?? 0) + (menu?.height ?? 0);
        }).toBeLessThanOrEqual(400);
    });

    // A phone's menu takes the room down to the screen's bottom when it needs it, so the
    // phone case is a tall screen: the whole menu fits and trade rows show below it
    for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 1200 }]) {
        test(`clicking outside an open menu only closes it (${viewport.width}px)`, async ({ page }) => {
            await page.setViewportSize(viewport);
            // Enough rows that some lie below the open menu
            const sandShop = { location: '3000.0, 64.0, 0.0', world: 'world', recipes: Array.from({ length: 30 }, (_, index) => recipe('SAND', index + 1, EMERALD_TYPE, 1)) };
            await openApp(page, '', { data: [...SHOP_DATA.data, sandShop] });

            await page.locator(WANT).click();
            await expect(page.locator(WANT_MENU)).toBeVisible();
            // Its last row loads on demand and makes the menu taller: measure the whole menu
            await expect(page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Exclude categories' })).toBeVisible();
            const row = await page.evaluate((menuSelector) => {
                const menuBottom = document.querySelector(menuSelector)?.getBoundingClientRect().bottom ?? 0;
                const box = [...document.querySelectorAll('.trade-row')]
                    .map(element => element.getBoundingClientRect())
                    .find(rect => rect.top > menuBottom && rect.bottom < innerHeight);
                return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            }, WANT_MENU);
            expect(row).toBeTruthy();
            await page.mouse.click(row!.x, row!.y);

            await expect(page.locator(WANT_MENU)).toBeHidden();
            await expect(page.locator(WANT)).not.toBeFocused();
            await expect(page.locator('dialog[open]')).toHaveCount(0);
            await expect(page.locator('.search-menu-backdrop')).toBeHidden();
        });
    }
});

test('pairs each amount with its item in a two-item cost', async ({ page }) => {
    await openApp(page, '', {
        data: [{
            location: '0.0, 64.0, 0.0',
            world: 'world',
            recipes: [{
                resultItem: { type: 'DIAMOND', name: '', amount: 1 },
                item1: { type: 'GOLD_INGOT', name: '', amount: 2 },
                item2: { type: 'IRON_INGOT', name: '', amount: 6 },
                stock: 5,
            }],
        }],
    });

    const row = page.locator(ROW);
    await expect(row.locator('.cost-amt')).toHaveText('2');
    await expect(row.locator('.cost-name .name-text')).toHaveText('Gold ingot + 6 Iron ingot');
    await expect(row.locator('.cost-name')).toHaveAttribute('title', '2× Gold ingot + 6× Iron ingot');
});

/**
 * Lines a menu draws between its sections, per boundary: the section's
 * and its last row's bottom border, the next section's and its heading's top border
 * @param page - Page
 * @param menu - Selector of the open menu
 * @returns How many lines each boundary draws
 */
function dividersPerBoundary(page: Page, menu: string): Promise<number[]> {
    return page.locator(`${menu} > .search-suggestion-section`).evaluateAll(sections => sections.slice(1).map((section, index) => {
        const previous = sections[index];
        const borders = [
            [previous, 'borderBottomWidth'],
            [previous?.querySelector(':scope > .search-suggestion-group > li:last-child'), 'borderBottomWidth'],
            [section, 'borderTopWidth'],
            [section.querySelector(':scope > .search-suggestion-heading'), 'borderTopWidth'],
        ] as const;
        return borders.filter(([element, side]) => element && Number.parseFloat(getComputedStyle(element)[side]) > 0).length;
    }));
}

test.describe('Field menu layout', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openApp(page);
    });

    test('every submenu opens in the menu\'s own place and width, and each boundary draws one line', async ({ page }) => {
        await page.locator(WANT).click();
        const menu = page.locator(WANT_MENU);
        await expect(menu.locator('.search-suggestion-submenu').first()).toBeVisible();
        const root = await menu.boundingBox();
        expect(await dividersPerBoundary(page, WANT_MENU)).toEqual(expect.not.arrayContaining([2, 3, 4]));
        const submenus = await menu.locator('.search-suggestion-submenu .suggestion-label').allTextContents();
        // List submenus (Shops & owners) and grid ones (Biomes) alike
        expect(submenus).toEqual(expect.arrayContaining(['Biomes', 'Shops & owners']));
        for (const label of submenus) {
            await menu.locator('.search-suggestion-submenu', { hasText: label }).click();
            await expect(menu.locator('.search-suggestion-back')).toBeVisible();
            const box = await menu.boundingBox();
            expect({ label, x: box?.x, y: box?.y, width: box?.width }).toEqual({ label, x: root?.x, y: root?.y, width: root?.width });
            expect({ label, lines: await dividersPerBoundary(page, WANT_MENU) }).toEqual({ label, lines: expect.not.arrayContaining([2, 3, 4]) });
            await page.keyboard.press('Escape');
            await expect(menu.locator('.search-suggestion-back')).toHaveCount(0);
        }
    });
});

test.describe('Lenses', () => {
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('clicking Buying opens on its filters and categories; one is picked in place and a filter can follow', async ({ page }) => {
        await page.locator(WANT).click();
        await expect(page.locator(`${WANT_MENU} .search-suggestion-heading`).first()).toHaveText('Filters');
        const category = (name: string) => page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: name });
        await category('Food').click();

        await expect(page.locator(ROW)).toHaveCount(4);
        expect(new Set(await resultNames(page))).toEqual(new Set(['Cooked beef']));
        await expect(page.locator(pill('lens-buy'))).toContainText('buying Food');
        await expect(page).toHaveURL(/[?&]lens=food/);

        // The menu stays open, so a filter can be ticked next; the counts follow it
        await expect(category('Food')).toHaveClass(/is-current/);
        await expect(category('Food')).toContainText('4');
        await page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: 'Best per item' }).click();
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(category('Food')).toContainText('1');
        await category('Ores & Minerals').click();
        await expect(category('Food')).not.toHaveClass(/is-current/);
        await expect(page.locator(pill('lens-buy'))).toContainText('buying Ores & Minerals');
        await expect(page.locator(ROW)).toHaveCount(1);

        await category('Ores & Minerals').click();
        await expect(page.locator(pill('lens-buy'))).toHaveCount(0);
        await expect(page.locator(WANT_MENU)).toBeVisible();
    });

    test('while typing the menu stays, its counts follow the search, and a pick keeps the text', async ({ page }) => {
        const category = (name: string) => page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: name });
        await page.locator(WANT).click();
        await expect(category('Food')).toContainText('4');

        await page.locator(WANT).fill('iron');
        await expect(page.locator(`${WANT_MENU} [role="option"]`).first()).toHaveText('Iron ingot');
        await expect(category('Ores & Minerals')).toContainText('1');
        await expect(category('Food')).toHaveClass(/is-empty/);

        await category('Ores & Minerals').click();
        await page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: 'Best per item' }).click();
        await expect(page.locator(WANT)).toHaveValue('iron');
        await expect(category('Ores & Minerals')).toHaveClass(/is-current/);
        await expect(page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: 'Best per item' })).toHaveClass(/is-current/);
        expect(await resultNames(page)).toEqual(['Iron ingot']);
    });

    test('Backspace in an empty Buying field removes the last pill', async ({ page }) => {
        await openApp(page, '?lens=food&filters=best');
        const pills = page.locator('#scope-pills .scope-pill');
        await expect(pills).toHaveCount(2);

        await page.locator(WANT).focus();
        await page.keyboard.press('Backspace');
        await expect(pills).toHaveCount(1);
        await expect(page.locator(pill('lens-buy'))).toBeVisible();
        await page.keyboard.press('Backspace');
        await expect(pills).toHaveCount(0);
        await expect(page.locator(ROW)).toHaveCount(7);
    });

    test('swap moves the lens to Paying; the empty-results hint removes it', async ({ page }) => {
        await openApp(page, '?lens=food');
        await expect(page.locator(ROW)).toHaveCount(4);

        await page.locator('#swap-search').click();
        await expect(page).toHaveURL(/[?&]paylens=food/);
        await expect(page.locator(pill('lens-pay'))).toContainText('paying with Food');
        await expect(page.locator('.no-results-hint')).toContainText('7 matching trades outside Food');

        await page.locator('.no-results-action').click();
        await expect(page.locator(ROW)).toHaveCount(7);
        await expect(page.locator('#scope-pills')).toBeHidden();
    });

    test('a menu over a search keeps it: Esc closes the menu, and a submenu filters only what is typed after it', async ({ page }) => {
        const owners = ['Alice', 'Bob', 'Carol'];
        await openApp(page, '', { data: SHOP_DATA.data.map((shop, index) => ({ ...shop, shopOwner: owners[index] })) });
        await page.locator(WANT).fill('Cooked beef');
        // Come back to a search later: the click opens the menu over it
        await page.locator(WANT).blur();
        await page.locator(WANT).click();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(WANT)).toHaveValue('Cooked beef');

        await page.locator(WANT).click();
        await page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Shops & owners' }).click();
        await page.keyboard.type('bo');
        const shops = page.locator(`${WANT_MENU} .search-suggestion-action`);
        await expect(shops).toHaveText([/Bob/]);
        await shops.first().click();

        await expect(page.locator(WANT)).toHaveValue('Cooked beef');
        await expect(page.locator(pill('shop'))).toBeVisible();
        await expect(page.locator(ROW)).toHaveCount(2);
    });

    test('Esc in a submenu goes back to the menu, and Esc there closes it', async ({ page }) => {
        await page.locator(WANT).click();
        await page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Biomes' }).click();
        await expect(page.locator(`${WANT_MENU} .search-suggestion-back`)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(page.locator(`${WANT_MENU} .search-suggestion-back`)).toHaveCount(0);
        await expect(page.locator(`${WANT_MENU} .search-suggestion-heading`).first()).toHaveText('Filters');

        await page.keyboard.press('Escape');
        await expect(page.locator(WANT_MENU)).toBeHidden();
    });

    test('removing a pill moves focus to the next pill, then back to the field', async ({ page }) => {
        await openApp(page, '?lens=food&filters=best');
        await page.locator(`${pill('lens-buy')} .scope-pill-clear`).click();
        const bestClear = page.locator(`${pill('filter-best')} .scope-pill-clear`);
        await expect(bestClear).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator(WANT)).toBeFocused();
    });
});

test.describe('Biomes', () => {
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('the Biomes row sits under Browse by and opens the biomes; a pick closes it, and its pill reopens the biomes', async ({ page }) => {
        await page.locator(WANT).click();
        await expect(page.locator(`${WANT_MENU} .search-suggestion-heading`)).toHaveText(['Filters', 'Categories', 'Browse by']);
        const biomesTile = page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Biomes' });
        await biomesTile.click();
        const desert = page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Desert' });
        await expect(desert).toContainText('1');

        // Typing filters the biomes
        await page.keyboard.type('des');
        await expect(page.locator(`${WANT_MENU} .search-suggestion-action`)).toHaveText([/^Desert/]);
        await desert.click();

        // Like a shop, a biome picked from its list closes the menu and keeps the search
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(WANT)).toHaveValue('');
        expect(await resultNames(page)).toEqual(['Sand']);
        await expect(page.locator(pill('biome-buy'))).toContainText('buying from Desert');
        await expect(page).toHaveURL(/[?&]biome=desert/);

        await page.locator(`${pill('biome-buy')} .scope-pill-body`).click();
        await expect(desert).toHaveClass(/is-current/);
        await page.keyboard.press('Escape');
        await page.locator(WANT).click();
        await expect(biomesTile).toContainText('Desert');
    });

    test('typing a biome name offers it after the categories; picking it clears the text', async ({ page }) => {
        await page.locator(WANT).fill('dese');
        const desert = page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Desert' });
        await desert.click();

        await expect(page.locator(WANT)).toHaveValue('');
        await expect(page.locator(pill('biome-buy'))).toContainText('buying from Desert');
        // The biome item rules load on demand: the search runs again when they arrive
        await expect.poll(() => resultNames(page)).toEqual(['Sand']);
    });

    test('a biome intersects the category; the empty-results hint removes both', async ({ page }) => {
        await openApp(page, '?biome=desert');
        await page.locator(WANT).click();
        await page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Food' }).click();
        await page.keyboard.press('Escape');
        await expect(page.locator(pill('lens-buy'))).toBeVisible();
        await expect(page.locator('.no-results-hint')).toContainText('7 matching trades outside Food and Desert');

        await page.locator('.no-results-action').click();
        await expect(page.locator(ROW)).toHaveCount(7);
        await expect(page.locator('#scope-pills')).toBeHidden();
    });
});

test.describe('Field menu on a touch screen', () => {
    test.use({ hasTouch: true, viewport: { width: 412, height: 800 } });
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('the first touch in the menu hides the keyboard and keeps the menu open', async ({ page }) => {
        await page.locator(WANT).tap();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await expect(page.locator(WANT)).toBeFocused();

        const food = page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Food' });
        await food.tap();
        // Leaving the field is what hides a phone's keyboard
        await expect(page.locator(WANT)).not.toBeFocused();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await expect(food).toHaveClass(/is-current/);
        await page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: 'Best per item' }).tap();
        await expect(page.locator(ROW)).toHaveCount(1);

        // Tapping the field again types; tapping the other field opens its menu instead
        await page.locator(WANT).tap();
        await expect(page.locator(WANT)).toBeFocused();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await food.tap();
        await page.locator(GIVE).tap();
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator('#searchGive-suggestions')).toBeVisible();
    });

    test('a bar below the menu closes it and shows how many trades the picks leave', async ({ page }) => {
        await page.locator(WANT).tap();
        await page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Food' }).tap();
        const done = page.locator('.search-menu-done');
        await expect(done).toHaveText(/^Show \d+ trades?$/);

        // The list ends above the bar, so its last rows aren't hidden behind it
        const menuBottom = await page.locator(WANT_MENU).evaluate(element => element.getBoundingClientRect().bottom);
        const barTop = await done.evaluate(element => element.getBoundingClientRect().top);
        expect(menuBottom).toBeLessThanOrEqual(barTop);

        await done.tap();
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(done).toBeHidden();
        await expect(page.locator(pill('lens-buy'))).toBeVisible();
    });

    test('Back closes the menu and keeps what was picked', async ({ page }) => {
        const start = page.url();
        await page.locator(WANT).tap();
        await page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: 'Food' }).tap();
        await expect(page).toHaveURL(/lens=/);
        const searched = page.url();

        await page.goBack();
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(pill('lens-buy'))).toBeVisible();
        expect(page.url()).toBe(searched);

        // The next Back is the usual one: the search before the menu
        await page.goBack();
        await expect(page.locator(pill('lens-buy'))).toBeHidden();
        expect(page.url()).toBe(start);
    });

    test('Back after opening a menu and picking nothing leaves no extra history entry', async ({ page }) => {
        const start = page.url();
        await page.locator(WANT).tap();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await page.goBack();
        await expect(page.locator(WANT_MENU)).toBeHidden();
        expect(page.url()).toBe(start);
        await page.locator(WANT).tap();
        await expect(page.locator(WANT_MENU)).toBeVisible();
    });
});

test.describe('Shulkers only', () => {
    const SHULKER_DATA = {
        data: [{
            location: '0.0, 64.0, 0.0', world: 'world', recipes: [
                recipe('SAND', 16, EMERALD_TYPE, 1),
                {
                    resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: Array.from({ length: 27 }, () => '- 64x SAND') },
                    item1: { type: 'EMERALD_BLOCK', name: '', amount: 5 },
                    stock: 2,
                },
                diamondsForShulkerOf('Cobblestone'),
                recipe('COOKED_BEEF', 1, EMERALD_TYPE, 2),
            ],
        }],
    };

    test.beforeEach(async ({ page }) => { await openApp(page, '', SHULKER_DATA); });

    test('a Buying search keeps only filled shulker boxes of that item', async ({ page }) => {
        await page.locator(WANT).fill('sand');
        await expect(page.locator(ROW)).toHaveCount(2);

        await page.keyboard.press('Alt+Digit3');
        await expect(page.locator(pill('filter-shulkers'))).toBeVisible();
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(page.locator(`${ROW} .result-amt`)).toHaveText('1728');
    });

    test('without a search it lists every trade with a filled shulker box on either side', async ({ page }) => {
        await turnOnInMenu(page, 'Shulker boxes');
        await expect(page.locator(ROW)).toHaveCount(2);
        const names = await resultNames(page);
        expect(names.toSorted((a, b) => a.localeCompare(b))).toEqual(['Diamond', 'Sand']);
    });
});

test.describe('Seller-named shulker boxes', () => {
    test('show the seller name next to the item and can be searched by it', async ({ page }) => {
        await openApp(page, '', {
            data: [{ location: '0.0, 64.0, 0.0', world: 'world', recipes: [bookBox('mending'), bookBox('silk touch')] }],
        });
        await expect(page.locator(`${ROW} .item-label`)).toHaveCount(2);
        const labels = await page.locator(`${ROW} .item-label`).allInnerTexts();
        expect(labels.toSorted((a, b) => a.localeCompare(b))).toEqual(['“mending”', '“silk touch”']);

        await page.locator(WANT).fill('mending');
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(page.locator(`${ROW} .item-label mark`)).toHaveText('mending');
    });

    test('each named box opens its own details', async ({ page }) => {
        await openApp(page, '', {
            data: [{ location: '0.0, 64.0, 0.0', world: 'world', recipes: [bookBox('mending'), bookBox('silk touch'), bookBox('sweeping edge iii')] }],
        });
        const silkRow = page.locator(ROW).filter({ has: page.locator('.item-label', { hasText: 'silk touch' }) });
        await silkRow.locator('.result-name .info-icon').click();
        await expect(page.locator('#trade-details-content .trade-detail-name')).toHaveText('Silk touch');
    });
});

test.describe('Seller-named bundles', () => {
    test('show as a bundle with the seller name, and without a Deal %', async ({ page }) => {
        await openApp(page, '', {
            data: [0, 1, 2].map(index => ({
                location: `${index * 1000}.0, 64.0, 0.0`, world: 'world', shopOwner: `Artist${index}`,
                recipes: [artBundle(index === 0 ? 'Coca-Cola' : `Art ${index}`, 4 + index)],
            })),
        });
        const cocaCola = page.locator(ROW).filter({ has: page.locator('.item-label', { hasText: 'Coca-Cola' }) });
        await expect(cocaCola.locator('.result-name .name-text')).toHaveText('Bundle');
        await expect(cocaCola.locator('.dev')).toHaveText('—');

        await page.locator(WANT).fill('coca');
        await expect(page.locator(ROW)).toHaveCount(1);
    });
});

/**
 * A protection block (glowing through a cosmetic Lure) for one diamond.
 * @param name - Item name
 * @param lore - Lore lines as the server writes them
 * @returns Raw recipe in data.json shape
 */
function protectionBlock(name: string, lore: readonly string[]) {
    return {
        resultItem: { type: 'COAL_ORE', name, amount: 1, lore, enchant: { 'minecraft:lure': 1 } },
        item1: { type: 'DIAMOND', name: '', amount: 1 },
        stock: 5,
    };
}

test.describe('Protection blocks', () => {
    const PROTECTION_DATA = {
        data: [{
            location: '0.0, 64.0, 0.0', world: 'world', recipes: [
                protectionBlock('Standard Protection Block', ['§7• §6Will protect 32x32 blocks.', '§8• §6Write §6§o/guide§6 for more informations.']),
                protectionBlock('Nether Protection Block', ['• Will protect 24x24 blocks.', '• Does not work in the Overworld.']),
                protectionBlock('16x16 Protection Block', ['§6Will protect 16x16 blocks.']),
                {
                    resultItem: { type: 'DIAMOND', name: '', amount: 4 },
                    item1: { type: 'REDSTONE_ORE', name: 'Large Protection Block', amount: 1, lore: ['• Will protect 64x64 blocks.'] },
                    stock: 5,
                },
            ],
        }],
    };

    test.beforeEach(async ({ page }) => { await openApp(page, '', PROTECTION_DATA); });

    test('the list shows the size before the name and where the block works after it', async ({ page }) => {
        const sizes = await page.locator(`${ROW} .result-name .item-tag-size`).allInnerTexts();
        expect(sizes.toSorted((a, b) => a.localeCompare(b))).toEqual(['16x16', '24x24', '32x32']);
        await expect(page.locator(`${ROW} .item-tag-restriction`)).toHaveText('Nether only');
        await expect(page.locator(ROW).filter({ hasText: 'Standard' }).locator('.result-name > :first-child')).toHaveClass(/item-tag-size/);
    });

    test('a name that starts with its size shows the size once, in the badge', async ({ page }) => {
        const row = page.locator(ROW).filter({ has: page.locator('.item-tag-size', { hasText: '16x16' }) });
        await expect(row.locator('.result-name .name-text')).toHaveText('protection block');
        await expect(row.locator('.result-name')).toHaveAttribute('title', '16x16 protection block');
    });

    test('a protection block used as payment gets its size too', async ({ page }) => {
        const row = page.locator(ROW).filter({ has: page.locator('.cost-name .item-tag-size') });
        await expect(row.locator('.cost-name .item-tag-size')).toHaveText('64x64');
        await expect(row.locator('.cost-name .name-text')).toHaveText('Large protection block');
    });

    test('on a phone the size badges stay whole next to a truncated name', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 800 });
        for (const badge of await page.locator(`${ROW} .item-tag-size`).all()) {
            const cell = await badge.locator('xpath=..').boundingBox();
            const box = await badge.boundingBox();
            expect(cell && box && box.x >= cell.x && box.x + box.width <= cell.x + cell.width).toBe(true);
        }
    });

    test('can be found by size', async ({ page }) => {
        await page.locator(WANT).fill('32x32');
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(page.locator(`${ROW} .result-name .name-text`)).toHaveText('Standard protection block');
    });

    test('details show readable lore and call the Lure enchantment a glint', async ({ page }) => {
        await page.locator(ROW).filter({ hasText: 'Standard protection block' }).locator('.result-name .info-icon').click();
        const details = page.locator('#trade-details-content');
        await expect(details.locator('.trade-detail-lore-line')).toHaveText(['Will protect 32x32 blocks.', 'Write /guide for more informations.']);
        await expect(details.locator('.trade-detail-enchant')).toHaveText('Glint effect');
    });
});

test.describe('Autocomplete', () => {
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('suggests item names and Enter accepts the highlighted one', async ({ page }) => {
        await page.locator(WANT).fill('be');
        const options = page.locator('#searchWant-suggestions [role="option"]');
        await expect(options.first()).toHaveText('Cooked beef');
        await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'true');

        await page.keyboard.press('ArrowDown');
        await expect(options.first()).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Enter');

        await expect(page.locator(WANT)).toHaveValue('Cooked beef');
        await expect(page.locator('#searchWant-suggestions')).toBeHidden();
        await expect(page.locator(ROW)).toHaveCount(4);
    });

    test('Enter closes the open menu: it keeps the typed search, or picks the highlighted category', async ({ page }) => {
        await page.locator(WANT).pressSequentially('iron');
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(WANT)).toHaveValue('iron');
        expect(await resultNames(page)).toEqual(['Iron ingot']);

        // A category picked with Enter closes the menu too (a click keeps it open for a filter)
        await page.locator(WANT).fill('');
        // The recent search ("iron", made by Enter above) and the six filters come first, then the categories.
        // The recent searches load on demand and a menu keeps the ones it opened with: reopen until "iron" shows
        await expect(async () => {
            await page.keyboard.press('Escape');
            await page.locator(WANT).click();
            await expect(page.locator(`${WANT_MENU} [data-section="recent"] [role="option"]`)).toHaveCount(1, { timeout: 500 });
        }).toPass();
        for (let step = 0; step < 8; step++) { await page.keyboard.press('ArrowDown'); }
        await expect(page.locator(`${WANT_MENU} [aria-selected="true"]`)).toContainText('Admin Currency');
        await page.keyboard.press('Enter');
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(pill('lens-buy'))).toContainText('buying Admin Currency');
    });

    test('Tab accepts the highlighted suggestion and moves to Paying', async ({ page }) => {
        await page.locator(WANT).fill('san');
        // The menu's code loads on demand: until it is in, ↓ and Tab act as for a closed menu
        await expect(page.locator('#searchWant-suggestions')).toBeVisible();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Tab');

        await expect(page.locator(WANT)).toHaveValue('Sand');
        await expect(page.locator(GIVE)).toBeFocused();
    });

    test('Shift+Tab in Paying goes straight back to Buying', async ({ page }) => {
        await page.locator(GIVE).focus();
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator(WANT)).toBeFocused();
    });

    test('Escape closes the suggestions, then clears the field', async ({ page }) => {
        await page.locator(WANT).fill('be');
        await expect(page.locator('#searchWant-suggestions')).toBeVisible();
        await page.keyboard.press('Escape');

        await expect(page.locator('#searchWant-suggestions')).toBeHidden();
        await expect(page.locator(WANT)).toHaveValue('be');
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT)).toHaveValue('');
    });

    test('with text typed, Escape in the Biomes list goes back, closes, then clears', async ({ page }) => {
        await page.locator(WANT).fill('dsada');
        await page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Biomes' }).click();
        await expect(page.locator(`${WANT_MENU} .search-suggestion-back`)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(page.locator(`${WANT_MENU} .search-suggestion-back`)).toHaveCount(0);
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(WANT)).toHaveValue('dsada');
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT)).toHaveValue('');
    });

    test('with no item name to complete, arrow down still moves into the results', async ({ page }) => {
        await page.locator(WANT).fill('Sand');
        await expect(page.locator('#searchWant-suggestions .search-suggestion-heading').first()).toHaveText('Filters');
        await page.keyboard.press('ArrowDown');
        await expect(page.locator(ROW).first()).toBeFocused();
    });
});

test.describe('URL search history', () => {
    test('search terms are restored from the URL', async ({ page }) => {
        await openApp(page, '?buy=beef&pay=%22diamond%22');
        await expect(page.locator(WANT)).toHaveValue('beef');
        await expect(page.locator(GIVE)).toHaveValue('"diamond"');
        await expect(page.locator(ROW)).toHaveCount(1);
    });

    test('searching updates the URL and Back returns to the previous probe', async ({ page }) => {
        await page.clock.install();
        await openApp(page);
        await page.locator(WANT).fill('sand');
        await expect(page).toHaveURL(/[?&]buy=sand/);

        // Let the probe settle into its own history entry: the next one gets a new entry
        await page.clock.runFor(QUICK_SEARCH.HISTORY_SETTLE_MS);
        const entries = await page.evaluate(() => history.length);
        await page.locator(WANT).fill('iron');
        await expect(page).toHaveURL(/[?&]buy=iron/);
        expect(await page.evaluate(() => history.length)).toBe(entries + 1);

        await page.goBack();
        await expect(page.locator(WANT)).toHaveValue('sand');
        await expect(page.locator(ROW)).toHaveCount(1);
    });
});

test.describe('Result rows', () => {
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('pressing + on a focused row adds it to the cart', async ({ page }) => {
        await page.locator(ROW).first().focus();
        await page.keyboard.press('+');
        await expect(page.locator('#cart-badge')).toHaveText('1');
        await expect(page.locator(`${ROW} .add-to-cart-btn.in-cart`)).toHaveCount(1);
    });

    test('highlighting part of a name keeps the spaces around it', async ({ page }) => {
        await page.locator(WANT).fill('beef');
        const name = page.locator(`${ROW} .result-name .name-text`).first();
        await expect(name.locator('mark')).toHaveText('beef');
        // innerText reflects rendering: flex layout used to drop the space before <mark>
        expect(await name.innerText()).toBe('Cooked beef');
    });
});

test.describe('Shulker box costs', () => {
    const SHULKER_SHOP = {
        data: [{ location: '-87.0, 68.0, 90.0', world: 'world', recipes: [diamondsForShulkerOf('COBBLESTONE'), diamondsForShulkerOf('STONE')] }],
    };

    test.beforeEach(async ({ page }) => { await openApp(page, '', SHULKER_SHOP); });

    test('trades for different shulker contents are told apart', async ({ page }) => {
        const costs = await page.locator(`${ROW} .cost-name .name-text`).allTextContents();
        expect(costs.toSorted((a, b) => a.localeCompare(b))).toEqual(['Cobblestone', 'Stone']);
        await expect(page.locator(`${ROW} .cost-amt`)).toHaveText(['1728', '1728']);

        const keys = await page.locator(ROW).evaluateAll(rows => rows.map(row => (row as HTMLElement).dataset['tradeKey']));
        expect(new Set(keys).size).toBe(2);
    });

    test('each row opens the details of its own shulker', async ({ page }) => {
        const stoneRow = page.locator(ROW).filter({ has: page.locator('.cost-name .name-text', { hasText: /^Stone$/ }) });
        await stoneRow.locator('.cost-name .info-icon').click();

        const details = page.locator('#trade-details-content');
        await expect(details.locator('.trade-detail-contents')).toHaveText('Contains 1728× Stone');
        // The contents line says it all: the lore it was read from is not repeated
        await expect(details.locator('.trade-detail-lore-line')).toHaveCount(0);
    });

    test('Paying search finds shulker contents', async ({ page }) => {
        await page.locator(GIVE).fill('cobble');
        await expect(page.locator(ROW)).toHaveCount(1);
        await expect(page.locator(`${ROW} .cost-name .name-text`)).toHaveText('Cobblestone');
    });
});
