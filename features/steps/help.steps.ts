/**
 * Step definitions for the help dialog and the column header tooltips
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';

const DIALOG = '#help-dialog';
const BUTTON = '#open-help';
const PANEL = `${DIALOG} [role="tabpanel"]:not([hidden])`;

/**
 * The item of the open tab whose caption contains a text
 * @param page
 * @param text
 */
function entry(page: Page, text: string) {
    return page.locator(PANEL).locator('.help-item, .help-cell').filter({ has: page.locator('dd', { hasText: text }) });
}

/**
 * A tab of the help
 * @param page
 * @param name
 */
function tab(page: Page, name: string) {
    return page.locator(DIALOG).getByRole('tab', { name, exact: true });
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

When('I open the {string} help tab', async ({ page }, name: string) => {
    await tab(page, name).click();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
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

Then('the help should have the tabs {string}', async ({ page }, list: string) => {
    const names = list.split(',').map(name => name.trim());
    await expect(page.locator(DIALOG).getByRole('tab')).toHaveText(names);
});

Then('the {string} help tab should be selected', async ({ page }, name: string) => {
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(PANEL)).toHaveCount(1);
    await expect(page.locator(PANEL)).toHaveAccessibleName(name);
    await expect(page.locator(PANEL)).toBeVisible();
});

Then('the {string} help tab should be focused', async ({ page }, name: string) => {
    await expect(tab(page, name)).toBeFocused();
});

Then('the help should explain {string} with {string}', async ({ page }, sample: string, text: string) => {
    const item = page.locator(PANEL).locator('.help-item, .help-cell').filter({ has: page.locator('.help-sample', { hasText: sample }) });
    await expect(item.locator('dd')).toContainText(text);
    await expect(item).toBeVisible();
});

Then('the help should draw the {string} button\'s icon for {string}', async ({ page }, button: string, caption: string) => {
    const icon = await page.locator(`.search-actions button[aria-label="${button}"] svg path`).getAttribute('d');
    const item = page.locator(PANEL).locator('.help-item').filter({ has: page.locator('dd', { hasText: new RegExp(`^${caption}`) }) });
    await expect(item.locator('.help-sample svg path')).toHaveAttribute('d', icon ?? 'no icon');
});

Then('the help should explain {string} with a struck-through row', async ({ page }, text: string) => {
    const stock = entry(page, text).locator('.help-sample .stock[data-full]');
    await expect(stock).toHaveCSS('text-decoration-line', 'line-through');
    await expect(stock).toHaveCSS('color', await resolveColour(page, '--color-bad-deal'));
    await expect(entry(page, text).locator('.help-sample .result-name')).toHaveCSS('text-decoration-line', 'line-through');
});

Then('the help\'s deal samples should have the colours of good and bad deals', async ({ page }) => {
    await expect(entry(page, 'Cheaper than usual').locator('.dev')).toHaveCSS('color', await resolveColour(page, '--color-good-deal'));
    await expect(entry(page, 'Dearer than usual').locator('.dev')).toHaveCSS('color', await resolveColour(page, '--color-bad-deal'));
});

Then('the help should tell more about {string} in a tooltip', async ({ page }, caption: string) => {
    const item = entry(page, caption);
    const more = await item.getAttribute('title');
    expect(more?.split(' ').length).toBeGreaterThan(3);
    // Screen readers get the same words after the caption
    await expect(item.locator('dd .visually-hidden')).toContainText(more ?? '');
});

Then('the help\'s content should be focused', async ({ page }) => {
    await expect(page.locator(PANEL)).toBeFocused();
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

/** Each item of the open tab: a sample, then its caption */
const ITEM = '.help-item, .help-cell, .help-actions li';
const SAMPLE = ':scope > :is(dt, .help-action)';
const CAPTION = ':scope > :is(dd, .help-action-caption)';

/**
 * How far apart the left edges of the open tab's captions are
 * @param captions - The captions
 */
async function captionSpread(captions: Locator): Promise<number> {
    const lefts = await captions.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().left));
    return Math.max(...lefts) - Math.min(...lefts);
}

Then('every caption of the help tab should start at the same x', async ({ page }) => {
    const captions = page.locator(PANEL).locator('dd, .help-action-caption');
    await expect(captions.first()).toBeVisible();
    // One x (±1px) for the whole tab
    await expect.poll(() => captionSpread(captions)).toBeLessThanOrEqual(1);
});

Then('every help sample should fit before its caption', async ({ page }) => {
    const items = page.locator(PANEL).locator(ITEM);
    await expect(items.first()).toBeVisible();
    const overflowing = await items.evaluateAll((nodes, selectors) => nodes.flatMap((item) => {
        const sample = item.querySelector(selectors.sample);
        const caption = item.querySelector(selectors.caption);
        if (!sample || !caption) { return [`${item.textContent ?? ''}: no sample or caption`]; }
        const fits = sample.scrollWidth <= sample.clientWidth + 1
            && sample.getBoundingClientRect().right <= caption.getBoundingClientRect().left;
        return fits ? [] : [item.textContent ?? ''];
    }), { sample: SAMPLE, caption: CAPTION });
    expect(overflowing).toEqual([]);
});

Then('the help\'s numbers should end where their sample column ends', async ({ page }) => {
    const numbers = page.locator(PANEL).locator(':is(.help-cell--numeric, .help-item--numeric) .help-sample .col');
    await expect(numbers.first()).toBeVisible();
    const gaps = await numbers.evaluateAll(nodes => nodes.map((node) => {
        const column = node.closest('.help-item, .help-cell')?.querySelector(':scope > dt');
        return Math.abs((column?.getBoundingClientRect().right ?? 0) - node.getBoundingClientRect().right);
    }));
    expect(gaps.length).toBeGreaterThan(5);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1);
});
