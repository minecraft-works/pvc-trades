/**
 * Step definitions for the recent searches at the top of the search field menus
 */
import { expect, type Page } from '@playwright/test';

import { STORAGE_KEYS } from '../../src/constants/storage-keys';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const WANT_FIELD = '#searchWant';
const BUYING_MENU = '#searchWant-suggestions';
const RECENT_SECTION = `${BUYING_MENU} [data-section="recent"]`;
const RECENT_OPTION = `${BUYING_MENU} .search-suggestion-recent`;

/**
 * Open the Buying menu by clicking its field, unless it is open
 * @param page - The page
 */
async function openBuyingMenu(page: Page): Promise<void> {
    if (!await page.locator(BUYING_MENU).isVisible()) { await page.locator(WANT_FIELD).click(); }
    await expect(page.locator(BUYING_MENU)).toBeVisible();
}

Given('the app is loaded with mock shop data, the recent search {string} and a controllable clock', async ({ page }, term: string) => {
    await page.addInitScript(([key, query]) => {
        localStorage.setItem(key, JSON.stringify([{ query, at: 0 }]));
    }, [STORAGE_KEYS.RECENT_SEARCHES, `buy=${term}`] as const);
    await page.clock.install();
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

When('I open the Buying menu', async ({ page }) => {
    await openBuyingMenu(page);
});

When('I empty the want field', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.locator(WANT_FIELD).fill('');
});

When('I add the first trade to the cart', async ({ page }) => {
    await page.locator('.trade-row:not(.no-results) .add-to-cart-btn').first().click();
    await expect(page.locator('#cart-badge')).toHaveText('1');
});

When('I choose the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).click();
});

When('I forget the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).locator('.suggestion-forget').click();
});

When('I move the highlight down {int} rows', async ({ page }, rows: number) => {
    for (let row = 0; row < rows; row++) { await page.keyboard.press('ArrowDown'); }
});

Then('the Buying menu should list the recent searches {string}', async ({ page }, labels: string) => {
    const expected = labels.split(', ');
    const shown = page.locator(`${RECENT_SECTION} .suggestion-label`);
    await expect(async () => {
        // The recent searches load on demand, and a menu shows those it opened with:
        // one still missing shows when the menu opens again
        const current = await shown.allTextContents();
        if (current.length < expected.length && current.every(label => expected.includes(label))) {
            await page.keyboard.press('Escape');
            await openBuyingMenu(page);
        }
        await expect(shown).toHaveText(expected, { timeout: 1000 });
    }).toPass();
    await expect(page.locator(`${RECENT_SECTION} .search-suggestion-heading`)).toHaveText('Recent');
    await expect(page.locator(RECENT_SECTION).getByRole('option')).toHaveCount(expected.length);
});

Then('the Buying menu should show no recent searches', async ({ page }) => {
    await openBuyingMenu(page);
    await expect(page.locator(`${BUYING_MENU} [data-section="filters"]`)).toBeVisible();
    await expect(page.locator(RECENT_SECTION)).toHaveCount(0);
});

Then('the recent search {string} should be highlighted', async ({ page }, label: string) => {
    const option = page.locator(RECENT_OPTION, { hasText: label });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(WANT_FIELD)).toHaveAttribute('aria-activedescendant', await option.getAttribute('id') ?? '');
});

Then('the highlighted option in the Buying menu should be {string}', async ({ page }, label: string) => {
    const option = page.locator(`${BUYING_MENU} [role="option"][aria-selected="true"]`);
    await expect(option.locator('.suggestion-label')).toHaveText(label);
    await expect(page.locator(WANT_FIELD)).toHaveAttribute('aria-activedescendant', await option.getAttribute('id') ?? '');
});

Then('{string} should be kept as a recent search', async ({ page }, term: string) => {
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key) ?? '', STORAGE_KEYS.RECENT_SEARCHES))
        .toContain(`"buy=${term}"`);
});

Then('the Buying category pill should read {string}', async ({ page }, text: string) => {
    await expect(page.locator('#scope-pills [data-pill="lens-buy"]')).toContainText(text);
});
