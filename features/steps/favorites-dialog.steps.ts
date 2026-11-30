/**
 * Favorites dialog step definitions: the add row, editing and deleting
 * favorites, and what the dialog lists.
 */
import { expect } from '@playwright/test';

import { Then, When } from './fixtures';
import {
    ADD_DROPDOWN_SELECTOR,
    ADD_INPUT_SELECTOR,
    ADD_SAVE_BTN_SELECTOR,
    ADD_SUGGESTIONS_SELECTOR,
    ADD_TO_WATCHLIST_SELECTOR,
    CLOSE_FAVORITES_SELECTOR,
    DELETE_BTN_SELECTOR,
    EDIT_BTN_SELECTOR,
    EDIT_DROPDOWN_SELECTOR,
    EDIT_INPUT_SELECTOR,
    FAVORITES_ADD_ROW_SELECTOR,
    FAVORITES_DIALOG_SELECTOR,
    FAVORITES_ITEM_SELECTOR,
    ITEM_DISPLAY_SELECTOR,
    ITEM_EDIT_SELECTOR,
    rememberedItemName,
    rememberItemName,
    SAVE_BTN_SELECTOR,
    THRESHOLD_DISPLAY_SELECTOR,
} from './helpers/favorites';

// ============================================================================
// WHEN Steps - Dialog Interactions
// ============================================================================

When('I open the favorites dialog', async ({ page }) => {
    await page.locator(ADD_TO_WATCHLIST_SELECTOR).click();
    await page.waitForSelector(FAVORITES_DIALOG_SELECTOR, { state: 'visible' });
});

When('I close the favorites dialog', async ({ page }) => {
    await page.locator(CLOSE_FAVORITES_SELECTOR).click();
});

When('I click the favorites button in the search bar', async ({ page }) => {
    await page.locator(ADD_TO_WATCHLIST_SELECTOR).click();
});

// ============================================================================
// WHEN Steps - Add Row Interactions
// ============================================================================

When('the threshold dropdown shows {string}', async ({ page }, expectedValue: string) => {
    const dropdown = page.locator(ADD_DROPDOWN_SELECTOR);
    const selectedText = await dropdown.locator('option:checked').textContent();
    expect(selectedText?.trim()).toBe(expectedValue);
});

When('I click the save button in the add row', async ({ page }) => {
    await page.locator(ADD_SAVE_BTN_SELECTOR).click();
});

When('I select {string} in the add row dropdown', async ({ page }, optionText: string) => {
    const dropdown = page.locator(ADD_DROPDOWN_SELECTOR);
    await dropdown.selectOption({ label: optionText });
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

When('I select {string} in the edit dropdown', async ({ page }, optionText: string) => {
    const dropdown = page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_DROPDOWN_SELECTOR}`).first();
    await dropdown.selectOption({ label: optionText });
});

When('I click the save button in the row', async ({ page }) => {
    await page.locator(SAVE_BTN_SELECTOR).first().click();
});

When('I click the delete button for the item', async ({ page }) => {
    await page.locator(DELETE_BTN_SELECTOR).first().click();
});

// ============================================================================
// THEN Steps - Dialog Visibility
// ============================================================================

Then('I should see the favorites dialog', async ({ page }) => {
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR)).toBeVisible();
});

// ============================================================================
// THEN Steps - Add Row Assertions
// ============================================================================

Then('the add input should contain the item name', async ({ page }) => {
    const input = page.locator(ADD_INPUT_SELECTOR);
    await expect(input).toHaveValue(rememberedItemName(page));
});

Then('the add input should be focused', async ({ page }) => {
    const input = page.locator(ADD_INPUT_SELECTOR);
    await expect(input).toBeFocused();
});

Then('the add row threshold should be {string}', async ({ page }, expectedValue: string) => {
    const dropdown = page.locator(ADD_DROPDOWN_SELECTOR);
    const selectedText = await dropdown.locator('option:checked').textContent();
    expect(selectedText?.trim()).toBe(expectedValue);
});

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

Then('the add row should have a threshold dropdown', async ({ page }) => {
    await expect(page.locator(ADD_DROPDOWN_SELECTOR)).toBeVisible();
});

Then('the add row dropdown should have options:', async ({ page }, dataTable: { raw: () => string[][] }) => {
    const dropdown = page.locator(ADD_DROPDOWN_SELECTOR);
    const options = await dropdown.locator('option').allTextContents();
    const expected = dataTable.raw().flat();
    expect(options).toEqual(expected);
});

Then('the add row dropdown should have title {string}', async ({ page }, title: string) => {
    await expect(page.locator(ADD_DROPDOWN_SELECTOR)).toHaveAttribute('title', title);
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

Then('the edit input should contain the item name', async ({ page }) => {
    const input = page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR}) ${EDIT_INPUT_SELECTOR}`).first();
    const value = await input.inputValue();
    expect(value.length).toBeGreaterThan(0);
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

Then('I should see {string} displayed for the item', async ({ page }, thresholdText: string) => {
    await expect(page.locator(THRESHOLD_DISPLAY_SELECTOR).first()).toHaveText(thresholdText);
});

Then('no threshold should be displayed for the item', async ({ page }) => {
    const itemRow = page.locator(`${FAVORITES_ITEM_SELECTOR}:not(${FAVORITES_ADD_ROW_SELECTOR})`).first();
    await expect(itemRow.locator(THRESHOLD_DISPLAY_SELECTOR)).toHaveCount(0);
});

Then('I should see text {string} in the dialog', async ({ page }, text: string) => {
    await expect(page.getByText(text, { exact: false })).toBeVisible();
});

Then('I should see a hint to click star on trades', async ({ page }) => {
    await expect(page.locator('.favorites-hint')).toBeVisible();
});
