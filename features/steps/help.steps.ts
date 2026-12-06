/**
 * Step definitions for the help dialog and the column header tooltips
 */
import { expect, type Page } from '@playwright/test';

import { Then, When } from './fixtures';

const DIALOG = '#help-dialog';
const BUTTON = '#open-help';

/**
 * The help entry whose description contains a text
 * @param page
 * @param text
 */
function entry(page: Page, text: string) {
    return page.locator(`${DIALOG} .help-entry`).filter({ has: page.locator('dd', { hasText: text }) });
}

/**
 * The colour a CSS custom property resolves to, as getComputedStyle reports colours
 * @param page
 * @param property
 */
function resolveColour(page: Page, property: string): Promise<string> {
    return page.evaluate((name) => {
        const probe = document.createElement('span');
        probe.style.color = `var(${name})`;
        document.body.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
    }, property);
}

When('I open the help', async ({ page }) => {
    await page.locator(BUTTON).click();
    await expect(page.locator(DIALOG)).toBeVisible();
});

When('I open the help from the keyboard', async ({ page }) => {
    await page.locator(BUTTON).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(DIALOG)).toBeVisible();
});

When('I press {string} in the want field', async ({ page }, key: string) => {
    await page.locator('#searchWant').focus();
    await page.keyboard.press(key);
});

When('I press {string} on the first trade row', async ({ page }, key: string) => {
    await page.locator('#results .trade-row').first().focus();
    await page.keyboard.press(key);
});

Then('the help dialog should be open', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeVisible();
});

Then('the help dialog should have the heading {string}', async ({ page }, heading: string) => {
    await expect(page.locator(DIALOG)).toHaveAccessibleName(heading);
    await expect(page.locator(DIALOG).getByRole('heading', { level: 2 })).toHaveText(heading);
});

Then('the help should have the sections {string}', async ({ page }, list: string) => {
    const titles = list.split(',').map(title => title.trim());
    await expect(page.locator(DIALOG).getByRole('heading', { level: 3 })).toHaveText(titles, { ignoreCase: true });
});

Then('the help should explain {string} with {string}', async ({ page }, sample: string, text: string) => {
    const line = page.locator(`${DIALOG} .help-entry`).filter({ has: page.locator('.help-sample', { hasText: sample }) });
    await expect(line.locator('dd')).toContainText(text);
});

Then('the help should explain {string} with a struck-through stock', async ({ page }, text: string) => {
    const stock = entry(page, text).locator('.help-sample .stock[data-full]');
    await expect(stock).toHaveCSS('text-decoration-line', 'line-through');
    await expect(stock).toHaveCSS('color', await resolveColour(page, '--color-bad-deal'));
});

Then('the help\'s deal samples should have the colours of good and bad deals', async ({ page }) => {
    await expect(entry(page, 'Cheaper than usual').locator('.dev')).toHaveCSS('color', await resolveColour(page, '--color-good-deal'));
    await expect(entry(page, 'Dearer than usual').locator('.dev')).toHaveCSS('color', await resolveColour(page, '--color-bad-deal'));
});

Then('the help\'s content should be focused', async ({ page }) => {
    await expect(page.locator(`${DIALOG} .dialog-body`)).toBeFocused();
});

Then('the help dialog should be closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).not.toBeVisible();
});

Then('the help button should be focused', async ({ page }) => {
    await expect(page.locator(BUTTON)).toBeFocused();
});

Then('every column header should have a tooltip', async ({ page }) => {
    const headers = page.locator('#table-header [role="columnheader"]');
    await expect(headers.first()).toBeVisible();
    for (const header of await headers.all()) {
        await expect(header).toHaveAttribute('title', /\S/);
    }
});
