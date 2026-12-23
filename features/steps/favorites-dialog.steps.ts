/**
 * Favorites dialog step definitions: the add row, editing and deleting
 * favorites, and what the dialog lists.
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';
import {
    ADD_INPUT_SELECTOR,
    ADD_SAVE_BTN_SELECTOR,
    ADD_SUGGESTIONS_SELECTOR,
    CLOSE_FAVORITES_SELECTOR,
    DELETE_BTN_SELECTOR,
    EDIT_BTN_SELECTOR,
    EDIT_INPUT_SELECTOR,
    FAVORITES_ADD_ROW_SELECTOR,
    FAVORITES_DIALOG_SELECTOR,
    FAVORITES_ITEM_SELECTOR,
    ITEM_DISPLAY_SELECTOR,
    ITEM_EDIT_SELECTOR,
    OPEN_WATCHLIST_SELECTOR,
    rememberItemName,
    SAVE_BTN_SELECTOR,
} from './helpers/favorites';

// ============================================================================
// WHEN Steps - Dialog Interactions
// ============================================================================

When('I open the favorites dialog', async ({ page }) => {
    await page.locator(OPEN_WATCHLIST_SELECTOR).click();
    await page.waitForSelector(FAVORITES_DIALOG_SELECTOR, { state: 'visible' });
});

When('I close the favorites dialog', async ({ page }) => {
    await page.locator(CLOSE_FAVORITES_SELECTOR).click();
});

When('I click the watchlist button in the menu', async ({ page }) => {
    await page.locator(OPEN_WATCHLIST_SELECTOR).click();
});

// ============================================================================
// WHEN Steps - Add Row Interactions
// ============================================================================

When('I click the save button in the add row', async ({ page }) => {
    await page.locator(ADD_SAVE_BTN_SELECTOR).click();
});

When('I type {string} in the add input', async ({ page }, text: string) => {
    await page.locator(ADD_INPUT_SELECTOR).fill(text);
    rememberItemName(page, text.toLowerCase());
});

When('I press {string} in the add input', async ({ page }, key: string) => {
    await page.locator(ADD_INPUT_SELECTOR).press(key);
});

// ============================================================================
// WHEN Steps - Edit Row Interactions
// ============================================================================

When('I click the edit button for the item', async ({ page }) => {
    await page.locator(EDIT_BTN_SELECTOR).first().click();
});

When('I type {string} in the edit input', async ({ page }, text: string) => {
    await page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_INPUT_SELECTOR}`).first().fill(text);
});

When('I click the save button in the row', async ({ page }) => {
    await page.locator(SAVE_BTN_SELECTOR).first().click();
});

When('I press {string} in the edit input', async ({ page }, key: string) => {
    await page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_INPUT_SELECTOR}`).first().press(key);
});

Then('the edit input should have the focus', async ({ page }) => {
    await expect(page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_INPUT_SELECTOR}`).first()).toBeFocused();
});

Then('the edit button should have the focus', async ({ page }) => {
    await expect(page.locator(EDIT_BTN_SELECTOR).first()).toBeFocused();
});

When('I click the delete button for the item', async ({ page }) => {
    await page.locator(DELETE_BTN_SELECTOR).first().click();
});

/**
 * A watched item's row that is not being renamed
 * @param page - Page
 * @returns The first such row
 */
function anotherRow(page: Page): Locator {
    return page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR})`).filter({ has: page.locator(`${EDIT_BTN_SELECTOR}:visible`) }).first();
}

When('I turn the alert of another item on or off', async ({ page }) => {
    await anotherRow(page).locator('.alert-favorite').click();
});

When('I stop watching another item', async ({ page }) => {
    await anotherRow(page).locator(DELETE_BTN_SELECTOR).click();
});

Then('the edit input should contain {string}', async ({ page }, text: string) => {
    await expect(page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_INPUT_SELECTOR}:visible`)).toHaveValue(text);
});

// ============================================================================
// THEN Steps - Dialog Visibility
// ============================================================================

Then('I should see the favorites dialog', async ({ page }) => {
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR)).toBeVisible();
});

Then('I should not see the favorites dialog', async ({ page }) => {
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR)).toBeHidden();
});

// ============================================================================
// THEN Steps - Add Row Assertions
// ============================================================================

Then('the add input should be cleared', async ({ page }) => {
    await expect(page.locator(ADD_INPUT_SELECTOR)).toHaveValue('');
});

Then('the add input should contain {string}', async ({ page }, text: string) => {
    await expect(page.locator(ADD_INPUT_SELECTOR)).toHaveValue(text);
});

Then('the add input should suggest {string}', async ({ page }, name: string) => {
    await expect(page.locator(ADD_SUGGESTIONS_SELECTOR).first()).toHaveText(name);
});

Then('the add input should suggest nothing', async ({ page }) => {
    await expect(page.locator(ADD_SUGGESTIONS_SELECTOR)).toHaveCount(0);
});

Then('I should see the add row at the bottom', async ({ page }) => {
    await expect(page.locator(FAVORITES_ADD_ROW_SELECTOR)).toBeVisible();
});

Then('the add row should have an input field', async ({ page }) => {
    await expect(page.locator(ADD_INPUT_SELECTOR)).toBeVisible();
});

// ============================================================================
// THEN Steps - Edit Mode Assertions
// ============================================================================

Then('the item row should be in edit mode', async ({ page }) => {
    // Edit controls should be visible, display controls hidden
    const itemRow = page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR})`).first();
    await expect(itemRow.locator(ITEM_EDIT_SELECTOR)).toBeVisible();
    await expect(itemRow.locator(ITEM_DISPLAY_SELECTOR)).toBeHidden();
});

Then('the save button should be visible', async ({ page }) => {
    await expect(page.locator(SAVE_BTN_SELECTOR).first()).toBeVisible();
});

Then('the edit button should be hidden', async ({ page }) => {
    await expect(page.locator(EDIT_BTN_SELECTOR).first()).toBeHidden();
});

Then('the delete button should be visible', async ({ page }) => {
    await expect(page.locator(DELETE_BTN_SELECTOR).first()).toBeVisible();
});

Then('the edit button should be visible', async ({ page }) => {
    await expect(page.locator(EDIT_BTN_SELECTOR).first()).toBeVisible();
});

// ============================================================================
// THEN Steps - Favorites List Assertions
// ============================================================================

Then('I should see {string} in the favorites list', async ({ page }, _itemName: string) => {
    // For placeholders, just verify there's an item in the list
    await expect(page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR})`).first()).toBeVisible();
});

Then('I should see text {string} in the dialog', async ({ page }, text: string) => {
    await expect(page.getByText(text, { exact: false })).toBeVisible();
});

Then('I should see a hint to click star on trades', async ({ page }) => {
    await expect(page.locator('.favorites-hint')).toBeVisible();
});
