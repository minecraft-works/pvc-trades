/**
 * Step definitions for the top bar on a phone: the search scrolls away and
 * comes back when the page goes up a little, a gallery's bar and its titles
 * under it (rendering/top-bar-view.ts); the fields' width; a gallery's short
 * filter labels
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { mockShopData } from '../../tests/helpers/app';
import { Given, Then, When } from './fixtures';

/** The search card, with the view tabs */
const SEARCH = 'body > header';

/** Where the page was scrolled before the keyboard moved along the bars */
const scrolledBefore = new WeakMap<Page, number>();

/**
 * Where an element is on the screen
 * @param locator - The element
 * @returns Its top, bottom and height, in pixels
 */
async function box(locator: Locator): Promise<{ readonly y: number; readonly bottom: number; readonly height: number }> {
    const found = await locator.boundingBox();
    const y = found?.y ?? 0;
    const height = found?.height ?? 0;
    return { y, bottom: y + height, height };
}

/**
 * Where an element's top is on the screen, rounded
 * @param locator - The element
 * @returns Pixels
 */
async function topOf(locator: Locator): Promise<number> {
    const { y } = await box(locator);
    return Math.round(y);
}

/**
 * Where an element's foot is on the screen
 * @param locator - The element
 * @returns Pixels
 */
async function bottomOf(locator: Locator): Promise<number> {
    const { bottom } = await box(locator);
    return bottom;
}

/**
 * Wait until the page stops scrolling: End scrolls smoothly, over several frames
 * @param page - Page
 */
async function scrollSettled(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(async () => {
        const before = globalThis.scrollY;
        await new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(resolve); }); });
        return globalThis.scrollY === before;
    })).toBe(true);
}

/**
 * The bar of the gallery that shows
 * @param page - Page
 * @returns Locator
 */
function bar(page: Page): Locator {
    return page.locator('.gallery-bar').filter({ visible: true });
}

/**
 * A search field's width, its buttons included
 * @param page - Page
 * @param id - The field's id
 * @returns Pixels
 */
async function fieldWidth(page: Page, id: string): Promise<number> {
    const found = await page.locator(`.search-input-wrapper:has(> #${id})`).boundingBox();
    return found?.width ?? 0;
}

Given('shops sell {int} different items', async ({ page }, count: number) => {
    const types = ['STONE', 'DIRT', 'SAND', 'GRAVEL', 'GLASS', 'OAK_LOG', 'COBBLESTONE', 'CLAY', 'BRICKS', 'TERRACOTTA'];
    const recipes = Array.from({ length: count }, (_, index) => ({
        resultItem: { type: types[index % types.length], name: '', amount: index + 1 },
        item1: { type: 'DIAMOND', name: '', amount: 1 },
        stock: 5,
    }));
    await mockShopData(page, { data: [{ shopName: 'Big shop', shopOwner: 'Ann', location: '100.0, 64.0, 10.0', world: 'World', recipes }] });
});

Then('the gallery\'s filter reads {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string) => {
    const segments = bar(page).locator('[aria-label="Show"] .dialog-segment');
    for (const [index, label] of [first, second, third].entries()) {
        await expect(segments.nth(index)).toHaveText(new RegExp(`^${label}\\s*\\d*$`, 'u'), { useInnerText: true });
    }
});

When('I scroll down the page', async ({ page }) => {
    await expect(page.locator('.map-art-photo-open').first()).toBeVisible();
    await page.evaluate(() => { globalThis.scrollBy(0, 1500); });
});

When('I scroll down the trades', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.evaluate(() => { globalThis.scrollBy(0, 1000); });
});

When('I scroll up a little', async ({ page }) => {
    await page.evaluate(() => { globalThis.scrollBy(0, -40); });
});

When('I scroll back to the page\'s top', async ({ page }) => {
    await page.evaluate(() => { globalThis.scrollTo(0, 0); });
});

When('I press Tab from the {string} tab into the gallery\'s bar', async ({ page }, name: string) => {
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['topBar'])).toBe('shown');
    await scrollSettled(page);
    scrolledBefore.set(page, await page.evaluate(() => globalThis.scrollY));
    await page.getByRole('tab', { name, exact: false }).focus();
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.gallery-bar') !== null)).toBe(true);
});

Then('the page stayed where it was', async ({ page }) => {
    await scrollSettled(page);
    expect(await page.evaluate(() => globalThis.scrollY)).toBe(scrolledBefore.get(page));
});

When('the focus goes back to a photo above the window', async ({ page }) => {
    await page.evaluate(() => {
        const above = [...document.querySelectorAll<HTMLElement>('.map-art-photo-open')].filter(photo => photo.getBoundingClientRect().bottom < 0);
        above.at(-1)?.focus();
    });
});

Then('the focused photo shows whole under the search, the gallery\'s bar and the divider stuck under it', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['topBar'])).toBe('shown');
    await scrollSettled(page);
    const photo = await box(page.locator('.map-art-photo-open:focus'));
    // What covers the window's top: the search, the bar, and the titles stuck under or in it
    const covered = await page.evaluate(() => {
        const bar = document.querySelector('[role="tabpanel"]:not([hidden]) > .gallery-bar')?.getBoundingClientRect().bottom ?? 0;
        const stuck = [...document.querySelectorAll('[role="tabpanel"]:not([hidden]) .view-divider')]
            .map(divider => divider.getBoundingClientRect())
            .filter(divider => divider.top <= bar)
            .map(divider => divider.bottom);
        return Math.max(document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0, bar, ...stuck);
    });
    expect(photo.y).toBeGreaterThanOrEqual(covered);
    expect(photo.bottom).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
});

Then('the first group\'s title stands as far from the gallery\'s bar at the page\'s top as when it sticks', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--gallery-bar-height'))).not.toBe('');
    const gaps = await page.evaluate(() => {
        const root = document.documentElement;
        const header = document.querySelector<HTMLElement>('body > header');
        const bar = document.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) > .gallery-bar');
        const title = document.querySelector('[role="tabpanel"]:not([hidden]) .view-divider');
        if (!header || !bar || !title) { return { rest: Number.NaN, stuck: 0 }; }
        root.dataset['topBar'] = 'shown';
        const shownAt = Number.parseFloat(getComputedStyle(root).getPropertyValue('--top-bar-top')) || 0;
        const barFoot = shownAt + header.offsetHeight + bar.offsetHeight;
        return {
            rest: Math.round(title.getBoundingClientRect().top - bar.getBoundingClientRect().bottom),
            stuck: Math.round(Number.parseFloat(getComputedStyle(title).top) - barFoot),
        };
    });
    expect(gaps.rest).toBe(gaps.stuck);
});

When('I tap the photo size {string}', async ({ page }, size: string) => {
    await bar(page).locator('[aria-label="Photo size"] .dialog-segment', { hasText: new RegExp(`^${size}$`, 'u') }).tap();
    await expect(page.locator('.map-art-page-body')).toHaveAttribute('data-size', { S: 'small', M: 'medium', L: 'large' }[size] ?? size);
    await scrollSettled(page);
});

Then('the first group\'s divider stands in the gallery\'s bar, between its filter and its sizes', async ({ page }) => {
    await scrollSettled(page);
    const divider = await box(page.locator('[role="tabpanel"]:not([hidden]) .view-divider').first());
    const inBar = await box(bar(page));
    expect(divider.y).toBeGreaterThanOrEqual(inBar.y);
    expect(divider.bottom).toBeLessThanOrEqual(inBar.bottom);
    const pill = await page.locator('[role="tabpanel"]:not([hidden]) .view-divider-pill').first().boundingBox();
    const filter = await bar(page).locator('[aria-label="Show"]').boundingBox();
    const sizes = await bar(page).locator('[aria-label="Photo size"]').boundingBox();
    expect(pill?.x ?? 0).toBeGreaterThan((filter?.x ?? 0) + (filter?.width ?? 0));
    expect((pill?.x ?? 0) + (pill?.width ?? 0)).toBeLessThan(sizes?.x ?? 0);
});

Then('the search is tucked away above the window', async ({ page }) => {
    await expect.poll(() => bottomOf(page.locator(SEARCH))).toBeLessThanOrEqual(0);
    await scrollSettled(page);
    expect(await bottomOf(page.locator(SEARCH))).toBeLessThanOrEqual(0);
});

Then('the search and the gallery\'s bar are tucked away above the window', async ({ page }) => {
    await expect.poll(() => bottomOf(page.locator(SEARCH))).toBeLessThanOrEqual(0);
    await expect.poll(() => bottomOf(bar(page))).toBeLessThanOrEqual(0);
});

Then('the search shows at the window\'s top', async ({ page }) => {
    // At the window's top (under the body's padding on a desktop), or at its own place when the page went all the way up
    await expect.poll(() => topOf(page.locator(SEARCH))).toBeGreaterThanOrEqual(0);
    expect(await topOf(page.locator(SEARCH))).toBeLessThanOrEqual(20);
});

Then('the search shows at the window\'s top, the gallery\'s bar and the group titles under it', async ({ page }) => {
    await expect.poll(() => topOf(page.locator(SEARCH))).toBe(0);
    const search = await box(page.locator(SEARCH));
    await expect.poll(() => topOf(bar(page))).toBe(Math.round(search.bottom));
    const { bottom } = await box(bar(page));
    const top = await page.locator('.view-divider').first().evaluate(element => Number.parseFloat(getComputedStyle(element).top));
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(1);
});

Then('the search, the gallery\'s bar with its background and the group title slide together', async ({ page }) => {
    // Tests switch transitions off: read what the stylesheets give each, on this screen
    const slides = await page.evaluate(() => {
        const found: Record<string, string> = {};
        const visit = (rules: CSSRuleList): void => {
            for (const rule of rules) {
                if (rule instanceof CSSMediaRule && globalThis.matchMedia(rule.conditionText).matches) { visit(rule.cssRules); }
                if (rule instanceof CSSLayerBlockRule) { visit(rule.cssRules); }
                if (rule instanceof CSSStyleRule && rule.style.transition) { found[rule.selectorText] = rule.style.transition; }
            }
        };
        for (const sheet of document.styleSheets) {
            try { visit(sheet.cssRules); } catch { /* another origin's sheet */ }
        }
        return [found['.search-container'], found['.gallery-bar'], found[':has(> .gallery-bar)::before'], found['.view-divider']];
    });
    const [search] = slides;
    expect(search).toMatch(/^top /u);
    expect(slides).toEqual([search, search, search, search]);
});

Then('the Buying field has the focus, as wide as the Paying field', async ({ page }) => {
    await expect(page.locator('#searchWant')).toBeFocused();
    expect(Math.abs(await fieldWidth(page, 'searchWant') - await fieldWidth(page, 'searchGive'))).toBeLessThanOrEqual(1);
});

When('I tap the Buying field', async ({ page }) => {
    await page.locator('#searchWant').tap();
});

Then('the Buying field is wider than the Paying field', async ({ page }) => {
    await expect.poll(async () => await fieldWidth(page, 'searchWant') - await fieldWidth(page, 'searchGive')).toBeGreaterThan(50);
});