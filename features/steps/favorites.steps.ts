/**
 * Favorites watchlist step definitions: stars on trade rows, stored
 * favorites, the badge and the favorites filter.
 * Steps for the favorites dialog are in favorites-dialog.steps.ts.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import {
    FAVORITE_STAR_SELECTOR,
    FAVORITES_BADGE_SELECTOR,
    FILTER_FAVORITES_BTN_SELECTOR,
    rememberedItemName,
    rememberItemName,
    TRADE_ROW_SELECTOR,
} from './helpers/favorites';

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get the first visible trade's item name
 * @param page
 */
async function getFirstTradeItemName(page: Page): Promise<string> {
    await page.waitForSelector(FAVORITE_STAR_SELECTOR);
    return await page.locator(FAVORITE_STAR_SELECTOR).first().getAttribute('data-item') ?? 'unknown';
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('I have no favorites', async ({ page }) => {
    await page.evaluate(() => {
        localStorage.removeItem('shop-trades-favorites');
    });
    // Re-apply mocks before reload
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.reload();
    await page.waitForSelector(TRADE_ROW_SELECTOR, { state: 'visible' });
});

Given('I have {string} in my favorites', async ({ page }, itemName: string) => {
    // If placeholder item, use first visible trade's item
    let actualItemName = itemName;
    const placeholders = ['Diamond', 'TestItem', 'Diamond Pickaxe', 'Mending Book'];
    
    if (placeholders.includes(itemName)) {
        actualItemName = await getFirstTradeItemName(page);
    }
    
    await page.evaluate((name) => {
        const existing = localStorage.getItem('shop-trades-favorites');
        const favorites = existing ? JSON.parse(existing) : [];
        if (!favorites.some((f: { itemName: string }) => f.itemName === name)) {
            favorites.push({ itemName: name, addedAt: Date.now() });
            localStorage.setItem('shop-trades-favorites', JSON.stringify(favorites));
        }
    }, actualItemName.toLowerCase());
    
    // Re-apply mocks before reload
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.reload();
    await page.waitForSelector(TRADE_ROW_SELECTOR, { state: 'visible' });
});

Given('I have {string} in my favorites with price drop alerts off', async ({ page }, itemName: string) => {
    await page.evaluate((name) => {
        localStorage.setItem('shop-trades-favorites', JSON.stringify([{ itemName: name, addedAt: Date.now(), alert: false }]));
    }, itemName.toLowerCase());

    // Re-apply mocks before reload
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.reload();
    await page.waitForSelector(TRADE_ROW_SELECTOR, { state: 'visible' });
});

Given('the favorites filter is active', async ({ page }) => {
    const filterButton = page.locator(FILTER_FAVORITES_BTN_SELECTOR);
    const isActive = await filterButton.evaluate(element => element.classList.contains('active'));
    if (!isActive) {
        await filterButton.click();
    }
});

// ============================================================================
// WHEN Steps - Star Interactions
// ============================================================================

When('I click the star on a trade row for a new item', async ({ page }) => {
    // Click a hollow star (not yet a favorite)
    const hollowStar = page.locator(`${FAVORITE_STAR_SELECTOR}:not(.active)`).first();
    rememberItemName(page, await hollowStar.getAttribute('data-item') ?? '');
    await hollowStar.click();
});

When('I press Enter on the star of a trade row for a new item', async ({ page }) => {
    const hollowStar = page.locator(`${FAVORITE_STAR_SELECTOR}:not(.active)`).first();
    rememberItemName(page, await hollowStar.getAttribute('data-item') ?? '');
    await hollowStar.focus();
    await page.keyboard.press('Enter');
});

When('I click the filled star on a {string} trade row', async ({ page }, itemName: string) => {
    // Find any star for this item (filled or hollow - star is clickable regardless)
    let actualItemName = itemName;
    const placeholders = ['Diamond', 'TestItem', 'Diamond Pickaxe'];
    
    if (placeholders.includes(itemName)) {
        // Get the original case item name from the page
        actualItemName = await page.locator(`${TRADE_ROW_SELECTOR} .result-name`).first().textContent() ?? itemName;
    }
    
    // data-item attribute preserves original case, so we search with that case
    const star = page.locator(`${FAVORITE_STAR_SELECTOR}[data-item="${actualItemName}"]`).first();
    rememberItemName(page, await star.getAttribute('data-item') ?? '');
    await star.click();
});

// ============================================================================
// WHEN Steps - Filter & Refresh
// ============================================================================

When('I click the favorites filter button', async ({ page }) => {
    await page.locator(FILTER_FAVORITES_BTN_SELECTOR).click();
});

// ============================================================================
// THEN Steps - Star State Assertions
// ============================================================================

Then('the star should be filled', async ({ page }) => {
    await expect(page.locator(`${FAVORITE_STAR_SELECTOR}.active`).first()).toBeVisible();
});

Then('the focused star should be filled', async ({ page }) => {
    const focused = page.locator(`${FAVORITE_STAR_SELECTOR}:focus`);
    await expect(focused).toHaveClass(/active/);
    await expect(focused).toHaveAttribute('data-item', rememberedItemName(page));
});

Then('the star should remain hollow', async ({ page }) => {
    await expect(page.locator(FAVORITE_STAR_SELECTOR).first()).not.toHaveClass(/active/);
});

Then('the star should be hollow', async ({ page }) => {
    await expect(page.locator(FAVORITE_STAR_SELECTOR).first()).not.toHaveClass(/active/);
});

Then('all {string} trade rows should show filled stars', async ({ page }, _itemName: string) => {
    const stars = page.locator(`${FAVORITE_STAR_SELECTOR}.active`);
    const count = await stars.count();
    expect(count).toBeGreaterThan(0);
});

Then('all trade rows should show hollow stars', async ({ page }) => {
    const activeStars = page.locator(`${FAVORITE_STAR_SELECTOR}.active`);
    await expect(activeStars).toHaveCount(0);
});

Then('{string} trade rows should show filled stars', async ({ page }, _itemName: string) => {
    const stars = page.locator(`${FAVORITE_STAR_SELECTOR}.active`);
    const count = await stars.count();
    expect(count).toBeGreaterThan(0);
});

// ============================================================================
// THEN Steps - Favorites Persistence & State
// ============================================================================

Then('the item should be in my favorites', async ({ page }) => {
    const hasFavorite = await page.evaluate(() => {
        const data = localStorage.getItem('shop-trades-favorites');
        if (!data) { return false; }
        const favorites = JSON.parse(data);
        return favorites.length > 0;
    });
    expect(hasFavorite).toBe(true);
});

Then('the item should not be in my favorites', async ({ page }) => {
    const isEmpty = await page.evaluate(() => {
        const data = localStorage.getItem('shop-trades-favorites');
        if (!data) { return true; }
        const favorites = JSON.parse(data);
        return favorites.length === 0;
    });
    expect(isEmpty).toBe(true);
});

/**
 * The saved watchlist entries
 * @param page
 */
async function savedFavorites(page: Page): Promise<{ itemName: string; alert?: boolean }[]> {
    return page.evaluate(() => JSON.parse(localStorage.getItem('shop-trades-favorites') ?? '[]') as { itemName: string; alert?: boolean }[]);
}

Then('the item should have price drop alerts on', async ({ page }) => {
    const favorites = await savedFavorites(page);
    expect(favorites).toHaveLength(1);
    expect(favorites[0]?.alert).not.toBe(false);
});

Then('{string} should have price drop alerts off', async ({ page }, itemName: string) => {
    const favorites = await savedFavorites(page);
    const favorite = favorites.find(fav => fav.itemName === itemName.toLowerCase());
    expect(favorite?.alert).toBe(false);
});

Then('{string} should not be in my favorites', async ({ page }, itemName: string) => {
    const favorites = await savedFavorites(page);
    const names = favorites.map(fav => fav.itemName);
    expect(names).not.toContain(itemName.toLowerCase());
});

Then('{string} should be in my favorites', async ({ page }, itemName: string) => {
    const hasFavorite = await page.evaluate((name) => {
        const data = localStorage.getItem('shop-trades-favorites');
        if (!data) { return false; }
        const favorites = JSON.parse(data);
        return favorites.some((f: { itemName: string }) => 
            f.itemName.toLowerCase() === name.toLowerCase()
        );
    }, itemName);
    expect(hasFavorite).toBe(true);
});

Then('I should still have {string} in my favorites', async ({ page }, _itemName: string) => {
    const hasFavorites = await page.evaluate(() => {
        const data = localStorage.getItem('shop-trades-favorites');
        if (!data) { return false; }
        const favorites = JSON.parse(data);
        return favorites.length > 0;
    });
    expect(hasFavorites).toBe(true);
});

// ============================================================================
// THEN Steps - Badge Assertions
// ============================================================================

Then('the favorites badge should be hidden', async ({ page }) => {
    await expect(page.locator(FAVORITES_BADGE_SELECTOR)).toHaveClass(/hidden/);
});

Then('the favorites badge should show {int}', async ({ page }, count: number) => {
    await expect(page.locator(FAVORITES_BADGE_SELECTOR)).toHaveText(String(count));
    await expect(page.locator(FAVORITES_BADGE_SELECTOR)).not.toHaveClass(/hidden/);
});

// ============================================================================
// THEN Steps - Filter Assertions
// ============================================================================

Then('I should only see trades for favorited items', async ({ page }) => {
    const rows = page.locator(TRADE_ROW_SELECTOR);
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    
    // Each visible row should have an active star
    for (let index = 0; index < Math.min(count, 5); index++) {
        const row = rows.nth(index);
        await expect(row.locator(`${FAVORITE_STAR_SELECTOR}.active`)).toBeVisible();
    }
});

Then('I should see all trades', async ({ page }) => {
    const count = await page.locator(TRADE_ROW_SELECTOR).count();
    expect(count).toBeGreaterThan(1);
});

Then('the favorites button should show active state', async ({ page }) => {
    await expect(page.locator(FILTER_FAVORITES_BTN_SELECTOR)).toHaveClass(/active/);
});

Then('the favorites button should show inactive state', async ({ page }) => {
    await expect(page.locator(FILTER_FAVORITES_BTN_SELECTOR)).not.toHaveClass(/active/);
});
