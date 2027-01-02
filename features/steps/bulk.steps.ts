/**
 * Step definitions for the bulk planner, buying and selling (ADR-041)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { cartQuantity, parseOffer } from './helpers/cart-offers';

const DIALOG = '#bulk-dialog';

/** An item stack of the shop data: amount and type, or the whole stack */
type Stack = readonly [number, string] | Readonly<Record<string, unknown>>;

const toItem = (stack: Stack): Readonly<Record<string, unknown>> => ('type' in stack ? stack : { type: stack[1], amount: stack[0], name: '' });

/** One shop with one trade */
interface ShopSpec {
    /** Its name, and its number: also its distance along X and its owner's number */
    readonly name: string;
    readonly index: number;
    /** What it hands out */
    readonly gives: Stack;
    /** What it takes */
    readonly takes: Stack;
    /** A second item it takes */
    readonly alsoTakes?: Stack;
    /** Times the trade can be made */
    readonly stock: number;
}

/**
 * A shop of its own with one trade
 * @param spec - Its name, trade and stock
 * @returns Shop data entry
 */
function shop(spec: ShopSpec): Record<string, unknown> {
    return {
        shopName: `${spec.name} ${String(spec.index)}`,
        shopOwner: `Farmer ${String(spec.index)}`,
        location: `${String(spec.index * 300)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{
            resultItem: toItem(spec.gives),
            item1: toItem(spec.takes),
            ...(spec.alsoTakes && { item2: toItem(spec.alsoTakes) }),
            stock: spec.stock,
        }],
    };
}

/**
 * Serve shop data and open the app
 * @param page - Page
 * @param shops - Shop data entries
 */
async function openWithShops(page: Page, shops: readonly Record<string, unknown>[]): Promise<void> {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: shops }) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
}

const dialog = (page: Page): Locator => page.locator(DIALOG);

const MENDING_ELYTRA = { type: 'ELYTRA', amount: 1, name: '', enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } };

Given('shops sell golden carrots in lots of different sizes, one with a full chest and one for cobblestone, and elytras with and without Mending', async ({ page }) => {
    await openWithShops(page, [
        shop({ name: 'Carrot shop', index: 1, gives: [32, 'GOLDEN_CARROT'], takes: [1, 'EMERALD_BLOCK'], stock: 2 }),
        shop({ name: 'Carrot shop', index: 2, gives: [16, 'GOLDEN_CARROT'], takes: [9, 'EMERALD'], stock: 10 }),
        // 54 stacks: every slot of a double chest, so it cannot take the payment (ADR-038)
        shop({ name: 'Carrot shop', index: 3, gives: [64, 'GOLDEN_CARROT'], takes: [1, 'EMERALD'], stock: 54 }),
        // Paid in goods: the planner skips it while shops take currency
        shop({ name: 'Carrot shop', index: 4, gives: [64, 'GOLDEN_CARROT'], takes: [1, 'COBBLESTONE'], stock: 10 }),
        shop({ name: 'Elytra shop', index: 5, gives: [1, 'ELYTRA'], takes: [20, 'EMERALD_BLOCK'], stock: 3 }),
        shop({ name: 'Elytra shop', index: 6, gives: [1, 'ELYTRA'], takes: [25, 'EMERALD_BLOCK'], stock: 2 }),
        shop({ name: 'Elytra shop', index: 7, gives: MENDING_ELYTRA, takes: [40, 'EMERALD_BLOCK'], stock: 1 }),
    ]);
});

/** Ninety enchantments of a diamond sword: Sharpness I to V, Unbreaking I to III and Looting 0 to II, with and without Mending */
const SWORD_ENCHANTMENTS = Array.from({ length: 90 }, (_unused, index) => ({
    'minecraft:sharpness': (index % 5) + 1,
    'minecraft:unbreaking': (Math.floor(index / 5) % 3) + 1,
    ...(Math.floor(index / 15) % 3 > 0 && { 'minecraft:looting': Math.floor(index / 15) % 3 }),
    ...(index >= 45 && { 'minecraft:mending': 1 }),
}));

Given('shops sell ninety kinds of enchanted diamond swords', async ({ page }) => {
    await openWithShops(page, SWORD_ENCHANTMENTS.map((enchant, index) => shop({
        name: 'Sword shop', index: index + 1, gives: { type: 'DIAMOND_SWORD', amount: 1, name: '', enchant }, takes: [5, 'EMERALD_BLOCK'], stock: 2,
    })));
});

Then('the bulk dialog opens at its top, the chosen item and the amount in view', async ({ page }) => {
    const body = dialog(page).locator('.bulk-body');
    await expect(dialog(page).getByRole('radiogroup', { name: 'Item' }).getByRole('radio')).toHaveCount(SWORD_ENCHANTMENTS.length);
    const amount = dialog(page).getByRole('textbox', { name: 'Amount' });
    await expect(amount).toBeFocused();
    const chosen = dialog(page).getByRole('radiogroup', { name: 'Item' }).locator('[aria-checked="true"]');
    expect(await body.evaluate(element => element.scrollTop)).toBe(0);
    const inBody = async (target: Locator): Promise<boolean> => {
        const [box, frame] = await Promise.all([target.boundingBox(), body.boundingBox()]);
        return box !== null && frame !== null && box.y >= frame.y && box.y + box.height <= frame.y + frame.height;
    };
    expect(await inBody(amount)).toBe(true);
    expect(await inBody(chosen)).toBe(true);
});

/** The bulk footer's height, as noted */
const footerHeights = new WeakMap<Page, number>();

/**
 * The bulk dialog's footer height
 * @param page - Page
 * @returns Pixels
 */
async function footerHeight(page: Page): Promise<number> {
    return dialog(page).locator('.dialog-footer').evaluate(element => element.getBoundingClientRect().height);
}

When('I note the bulk footer\'s height', async ({ page }) => {
    footerHeights.set(page, await footerHeight(page));
});

Then('the bulk footer is as tall as noted', async ({ page }) => {
    expect(await footerHeight(page)).toBe(footerHeights.get(page));
});

Given('shops buy diamonds for emeralds, one with a full chest, one that wants dirt too, and others for inactivity tickets, gold, iron and netherite', async ({ page }) => {
    await openWithShops(page, [
        shop({ name: 'Diamond buyer', index: 1, gives: [1, 'EMERALD_BLOCK'], takes: [1, 'DIAMOND'], stock: 40 }),
        shop({ name: 'Diamond buyer', index: 2, gives: [8, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 100 }),
        // 54 stacks of emeralds fill a double chest: it cannot take the diamonds (ADR-038)
        shop({ name: 'Diamond buyer', index: 3, gives: [64, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 54 }),
        shop({ name: 'Diamond buyer', index: 4, gives: [64, 'EMERALD'], takes: [1, 'DIAMOND'], alsoTakes: [1, 'DIRT'], stock: 10 }),
        // Sells an elytra for diamonds: no buyer of diamonds, and not counted as one
        shop({ name: 'Elytra shop', index: 5, gives: [1, 'ELYTRA'], takes: [20, 'DIAMOND'], stock: 3 }),
        // Pays in an admin currency: a payout of its own
        shop({ name: 'Diamond buyer', index: 6, gives: { type: 'PAPER', name: 'Inactivity Ticket', amount: 1 }, takes: [1, 'DIAMOND'], stock: 30 }),
        // One buyer each: more currencies than the payout row shows at once
        shop({ name: 'Diamond buyer', index: 7, gives: [2, 'GOLD_INGOT'], takes: [1, 'DIAMOND'], stock: 10 }),
        shop({ name: 'Diamond buyer', index: 8, gives: [1, 'IRON_BLOCK'], takes: [1, 'DIAMOND'], stock: 10 }),
        shop({ name: 'Diamond buyer', index: 9, gives: [1, 'NETHERITE_INGOT'], takes: [64, 'DIAMOND'], stock: 2 }),
    ]);
});

/**
 * The bulk button of a search field
 * @param page - Page
 * @param field - "Buying" or "Paying"
 * @returns The button
 */
function bulkButton(page: Page, field: string): Locator {
    return page.locator(field === 'Buying' ? '#bulk-search-want' : '#bulk-search-give');
}

When('I open {string} from the {word} field', async ({ page }, action: string, field: string) => {
    const button = bulkButton(page, field);
    await expect(button).toHaveAccessibleName(new RegExp(`^${action.split(' ', 1)[0] ?? ''} a bulk amount of `));
    await button.click();
    await expect(dialog(page)).toBeVisible();
});

Then('the {word} field offers {string}', async ({ page }, field: string, label: string) => {
    await expect(bulkButton(page, field)).toBeVisible();
    await expect(bulkButton(page, field)).toHaveAccessibleName(label);
    await expect(bulkButton(page, field)).toHaveAttribute('title', label);
});

Then('the {word} field offers no bulk button', async ({ page }, field: string) => {
    await expect(bulkButton(page, field)).toBeHidden();
});

Then('the bulk buy dialog is titled {string}', async ({ page }, name: string) => {
    await expect(page.getByRole('dialog', { name: `Buy in bulk: ${name}`, exact: true })).toBeVisible();
});

Then('the bulk sell dialog is titled {string}', async ({ page }, name: string) => {
    await expect(page.getByRole('dialog', { name: `Sell in bulk: ${name}`, exact: true })).toBeVisible();
});

Then('the bulk dialog is titled {string} with {string}', async ({ page }, name: string, enchantments: string) => {
    await expect(dialog(page).locator('.bulk-title-name')).toHaveText(name);
    await expect(dialog(page).locator('.bulk-enchants')).toHaveText(enchantments);
});

Then('the bulk dialog offers no choice of items', async ({ page }) => {
    await expect(dialog(page).getByRole('radiogroup', { name: 'Unit' })).toBeVisible();
    await expect(dialog(page).getByRole('radiogroup', { name: 'Item' })).toHaveCount(0);
});

Then('the bulk dialog offers the items {string} with the first chosen', async ({ page }, names: string) => {
    const items = dialog(page).getByRole('radiogroup', { name: 'Item' }).getByRole('radio');
    const labels = names.split('; ');
    await expect(items).toHaveCount(labels.length);
    for (const [index, label] of labels.entries()) {
        await expect(items.nth(index)).toHaveAccessibleName(label);
    }
    await expect(items.first()).toHaveAttribute('aria-checked', 'true');
});

const payoutChips = (page: Page): Locator => dialog(page).getByRole('radiogroup', { name: 'Get paid in' }).getByRole('radio');
const moreCurrencies = (page: Page): Locator => dialog(page).locator('.bulk-chip-more');

/**
 * Whether a group of chips wraps: never scrolled, every chip inside its box (runs in the page)
 * @param element - The chips' radio group
 * @returns "wraps", or what is wrong
 */
function describeChipsLayout(element: Element): string {
    const box = element.getBoundingClientRect();
    const inside = [...element.children].every((chip) => {
        const chipBox = chip.getBoundingClientRect();
        return chipBox.top >= box.top - 1 && chipBox.bottom <= box.bottom + 1 && chipBox.right <= box.right + 1;
    });
    const scrolls = getComputedStyle(element).overflowY !== 'visible' || element.scrollHeight > element.clientHeight + 1;
    return inside && !scrolls ? 'wraps' : 'scrolls or overflows';
}

Then('the item chips wrap rather than scroll', async ({ page }) => {
    const group = dialog(page).getByRole('radiogroup', { name: 'Item' });
    await expect.poll(async () => group.evaluate(describeChipsLayout)).toBe('wraps');
});

Then('the bulk dialog takes the full height, like Opportunities', async ({ page }) => {
    // Opportunities and the other list dialogs take min(84dvh, 760px): .app-dialog--tall
    await expect.poll(async () => dialog(page).evaluate(element => element.getBoundingClientRect().height / Math.min(innerHeight * 0.84, 760))).toBeCloseTo(1, 2);
});

Then('the bulk dialog gets paid in {string}', async ({ page }, name: string) => {
    await expect(payoutChips(page).and(page.getByRole('radio', { name, exact: true }))).toHaveAttribute('aria-checked', 'true');
});

Then('the payout chips fit in one row, with more currencies and {string} last', async ({ page }, last: string) => {
    await expect(payoutChips(page).last()).toHaveAccessibleName(last);
    await expect(moreCurrencies(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(moreCurrencies(page)).toHaveAccessibleName(/^More currencies \(\d+\)$/);
    const tops = await dialog(page).locator('.bulk-payout-chips .dialog-chip').evaluateAll(chips => chips.map(chip => chip.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
});

When('I show more currencies', async ({ page }) => {
    await moreCurrencies(page).click();
    await expect(moreCurrencies(page)).toHaveAttribute('aria-expanded', 'true');
});

When('I show fewer currencies', async ({ page }) => {
    await moreCurrencies(page).click();
    await expect(moreCurrencies(page)).toHaveAttribute('aria-expanded', 'false');
});

Then('the payout chips are {string}', async ({ page }, names: string) => {
    const labels = names.split('; ');
    await expect(payoutChips(page)).toHaveCount(labels.length);
    for (const [index, label] of labels.entries()) {
        await expect(payoutChips(page).nth(index)).toHaveAccessibleName(label);
    }
});

When('I choose to get paid in {string}', async ({ page }, name: string) => {
    const chip = dialog(page).getByRole('radiogroup', { name: 'Get paid in' }).getByRole('radio', { name, exact: true });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-checked', 'true');
});

When('I choose the item {string} with the arrow keys', async ({ page }, name: string) => {
    const group = dialog(page).getByRole('radiogroup', { name: 'Item' });
    await group.locator('[aria-checked="true"]').focus();
    await page.keyboard.press('ArrowRight');
    const chosen = group.getByRole('radio', { name, exact: true });
    await expect(chosen).toBeFocused();
    await expect(chosen).toHaveAttribute('aria-checked', 'true');
});

Then('the bulk buy units are {string} with {string} chosen', async ({ page }, labels: string, chosen: string) => {
    const units = dialog(page).getByRole('radiogroup', { name: 'Unit' }).getByRole('radio');
    await expect(units).toHaveText(labels.split(', '));
    await expect(dialog(page).getByRole('radio', { name: chosen })).toHaveAttribute('aria-checked', 'true');
});

When('I tap {string} in the bulk buy dialog', async ({ page }, label: string) => {
    await dialog(page).getByRole('button', { name: label, exact: true }).click();
});

When('I choose the unit {string} with the arrow keys', async ({ page }, label: string) => {
    const group = dialog(page).getByRole('radiogroup', { name: 'Unit' });
    const chosen = group.locator('[role="radio"][aria-checked="true"]');
    await chosen.focus();
    const labels = await group.getByRole('radio').allTextContents();
    const steps = labels.indexOf(label) - labels.indexOf(await chosen.innerText());
    for (let step = 0; step < Math.abs(steps); step++) {
        await page.keyboard.press(steps < 0 ? 'ArrowLeft' : 'ArrowRight');
    }
    await expect(group.getByRole('radio', { name: label })).toBeFocused();
    await expect(group.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true');
});

When('I type {int} as the bulk buy amount', async ({ page }, amount: number) => {
    await dialog(page).getByRole('textbox', { name: 'Amount' }).fill(String(amount));
});

Then('the bulk buy amount is {int} stacks, {string}', async ({ page }, amount: number, items: string) => {
    await expect(dialog(page).getByRole('textbox', { name: 'Amount' })).toHaveValue(String(amount));
    await expect(dialog(page).getByRole('radio', { name: 'Stacks' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog(page).locator('.bulk-equivalent')).toHaveText(items);
});

/**
 * Check a shop's row of the plan
 * @param options - The page, the list's name, the shop and what its row should say
 * @param options.page - Page
 * @param options.list - Accessible name of the list of shops
 * @param options.shopName - The shop
 * @param options.total - Its total on the right
 * @param options.each - The muted line under it
 */
async function expectShopRow(options: { readonly page: Page; readonly list: string; readonly shopName: string; readonly total: string; readonly each: string }): Promise<void> {
    const { page, list, shopName } = options;
    const row = dialog(page).getByRole('list', { name: list }).getByRole('listitem')
        .filter({ has: page.locator('.bulk-line-name', { hasText: shopName }) });
    await expect(row.locator('.bulk-line-total')).toHaveText(options.total);
    await expect(row.locator('.bulk-line-each')).toHaveText(options.each);
}

Then('the plan buys from {string} for {string}, {string}', async ({ page }, shopName: string, total: string, each: string) => {
    await expectShopRow({ page, shopName, total, each, list: 'Shops to buy from' });
});

Then('the plan sells to {string} for {string}, {string}', async ({ page }, shopName: string, total: string, each: string) => {
    await expectShopRow({ page, shopName, total, each, list: 'Shops to sell to' });
});

Then('the plan says {string} because of {string}', async ({ page }, text: string, reasons: string) => {
    const skipped = dialog(page).locator('.bulk-skipped');
    await expect(skipped).toHaveText(text);
    await expect(skipped).toHaveAttribute('title', reasons);
});

Then('the bulk buy footer reads {string} for {string}', async ({ page }, summary: string, total: string) => {
    await expect(dialog(page).locator('.bulk-count')).toHaveText(summary);
    await expect(dialog(page).locator('.bulk-total')).toHaveText(total);
    await expect(dialog(page).getByRole('button', { name: 'Add to cart' })).toBeEnabled();
});

Then('the bulk buy warns {string}', async ({ page }, warning: string) => {
    await expect(dialog(page).locator('.bulk-shortfall')).toHaveText(warning);
});

Then('a screen reader hears {string}', async ({ page }, announcement: string) => {
    await expect(dialog(page).locator('[aria-live="polite"]')).toHaveText(announcement);
});

When('I add the plan to the cart', async ({ page }) => {
    await dialog(page).getByRole('button', { name: 'Add to cart' }).click();
});

When('I show the plan\'s shop {string} on the map', async ({ page }, shopName: string) => {
    await dialog(page).locator('.bulk-line-shop', { hasText: shopName }).click();
    await expect(page.locator('#map-dialog')).toBeVisible();
});

Then('the cart holds the trade {string} {int} time(s)', async ({ page }, description: string, times: number) => {
    const offer = parseOffer(description);
    await expect.poll(() => cartQuantity(page, offer)).toBe(times);
});

Then('the bulk buy dialog should be closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
});

Then('the plan says {string}', async ({ page }, text: string) => {
    await expect(dialog(page).locator('.bulk-plan .bulk-empty')).toHaveText(text);
});

Then('the bulk dialog cannot add anything to the cart', async ({ page }) => {
    await expect(dialog(page).locator('.bulk-count')).toBeEmpty();
    await expect(dialog(page).getByRole('button', { name: 'Add to cart' })).toBeDisabled();
});

const amountField = (page: Page): Locator => dialog(page).getByRole('textbox', { name: 'Amount' });

Then('the bulk amount reads {int} and cannot go higher', async ({ page }, amount: number) => {
    await expect(amountField(page)).toHaveValue(String(amount));
    await expect(dialog(page).getByRole('button', { name: 'More', exact: true })).toBeDisabled();
});

Then('the plan does not sell to {string}', async ({ page }, shopName: string) => {
    const rows = dialog(page).getByRole('list', { name: 'Shops to sell to' }).getByRole('listitem');
    await expect(rows.first()).toBeVisible();
    await expect(rows.filter({ has: page.locator('.bulk-line-name', { hasText: shopName }) })).toHaveCount(0);
});

Then(/^the bulk amount field (has|does not have) the focus$/u, async ({ page }, has: unknown) => {
    await (has === 'has' ? expect(amountField(page)).toBeFocused() : expect(amountField(page)).not.toBeFocused());
});

When('I clear the bulk amount', async ({ page }) => {
    await amountField(page).clear();
});

When('I type {int} over the bulk amount', async ({ page }, amount: number) => {
    await expect(amountField(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(String(amount));
});

When('I tab to the bulk dialog\'s {string} and press Enter', async ({ page }, label: string) => {
    const button = dialog(page).getByRole('button', { name: label, exact: true });
    // Tab through the dialog's controls (at most all of them) until the button has the focus
    const controls = await dialog(page).locator('button, input, [tabindex="0"]').count();
    for (let pressed = 0; pressed <= controls && !await button.evaluate(element => element === document.activeElement); pressed++) {
        await page.keyboard.press('Tab');
    }
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
});

When('I press Tab to leave the bulk amount', async ({ page }) => {
    await amountField(page).focus();
    await page.keyboard.press('Tab');
    await expect(amountField(page)).not.toBeFocused();
});

When('I press Space on {string} in the bulk dialog', async ({ page }, label: string) => {
    const button = dialog(page).getByRole('button', { name: label, exact: true });
    await button.focus();
    await page.keyboard.press('Space');
});

Then('the bulk amount buttons are at least {int} pixels tall', async ({ page }, pixels: number) => {
    const stepper = dialog(page).getByRole('group', { name: 'Amount' });
    for (const control of [stepper.getByRole('button', { name: 'Fewer' }), amountField(page), stepper.getByRole('button', { name: 'More' })]) {
        const box = await control.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(pixels);
    }
});

When('I tap the bulk amount\'s {string} button {int} time(s)', async ({ page }, label: string, times: number) => {
    const button = dialog(page).getByRole('button', { name: label, exact: true });
    for (let tap = 0; tap < times; tap++) {
        const before = await amountField(page).inputValue();
        await button.tap();
        await expect(amountField(page)).not.toHaveValue(before);
    }
});

When('I try to open {string} from the {word} field', async ({ page }, action: string, field: string) => {
    const button = bulkButton(page, field);
    await expect(button).toHaveAccessibleName(new RegExp(`^${action.split(' ', 1)[0] ?? ''} a bulk amount of `));
    await button.click();
});
