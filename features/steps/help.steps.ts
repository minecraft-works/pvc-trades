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
    return page.locator(PANEL).locator('.help-item').filter({ has: page.locator('.help-caption', { hasText: text }) });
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
    const item = page.locator(PANEL).locator('.help-item').filter({ has: page.locator('.help-sample', { hasText: sample }) });
    await expect(item.locator('.help-caption')).toContainText(text);
    await expect(item).toBeVisible();
});

Then('the help should draw the {string} button\'s icon for {string}', async ({ page }, button: string, caption: string) => {
    const icon = await page.locator(`.search-actions button[aria-label="${button}"] svg path`).getAttribute('d');
    const item = page.locator(PANEL).locator('.help-item').filter({ has: page.locator('.help-caption', { hasText: new RegExp(`^${caption}`) }) });
    await expect(item.locator('.help-sample svg path')).toHaveAttribute('d', icon ?? 'no icon');
});

Then('every button of the header should be in the help\'s {string}, drawn with its icon', async ({ page }, title: string) => {
    const header = page.locator('.search-actions button:visible');
    await expect(header.first()).toBeVisible();
    const buttons = await header.evaluateAll(elements => elements.map(element => ({
        label: element.getAttribute('aria-label') ?? '',
        icon: element.querySelector(':scope svg path')?.getAttribute('d') ?? '',
    })));
    const section = page.locator(PANEL).locator('.help-section').filter({ has: page.locator('.dialog-section-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
    const drawn = await section.locator('.help-sample svg path').evaluateAll(paths => paths.map(path => path.getAttribute('d')));
    // Every header button, named by its label when its icon is missing from the help
    expect(buttons.filter(({ icon }) => !drawn.includes(icon)).map(({ label }) => label)).toEqual([]);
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
    const row = entry(page, caption).locator('button.help-entry');
    const more = await row.getAttribute('title');
    expect(more?.split(' ').length).toBeGreaterThan(3);
    // A tap shows the same words under the row
    await expect(entry(page, caption).locator('.help-more')).toHaveText(more ?? '');
});

When('I tap the {string} help row', async ({ page }, caption: string) => {
    await entry(page, caption).locator('button.help-entry').click();
});

Then('the {string} help row should tell more', async ({ page }, caption: string) => {
    await expect(entry(page, caption).locator('button.help-entry')).toHaveAttribute('aria-expanded', 'true');
    const more = entry(page, caption).locator('.help-more');
    await expect(more).toBeVisible();
    const text = await more.innerText();
    expect(text.split(' ').length).toBeGreaterThan(3);
});

Then('the {string} help row should tell no more', async ({ page }, caption: string) => {
    await expect(entry(page, caption).locator('button.help-entry')).toHaveAttribute('aria-expanded', 'false');
    await expect(entry(page, caption).locator('.help-more')).toBeHidden();
});

Then('the help should not ask to hover', async ({ page }) => {
    const notes = await page.locator(`${DIALOG} .help-note`).allTextContents();
    expect(notes.filter(note => /hover|dotted/i.test(note))).toEqual([]);
    await expect(page.locator(PANEL).locator('.help-caption').first()).toHaveCSS('text-decoration-line', 'none');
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

/**
 * How far apart the given edges of some elements of the open tab are
 * @param elements - The elements
 * @param edge - Which edge
 */
async function spread(elements: Locator, edge: 'left' | 'right'): Promise<number> {
    const xs = await elements.evaluateAll((nodes, side) => nodes.map(node => node.getBoundingClientRect()[side]), edge);
    return Math.max(...xs) - Math.min(...xs);
}

Then('every caption of the help tab should start at the same x', async ({ page }) => {
    // Only the rows that show: on a touch screen the mouse-only ones are hidden
    const captions = page.locator(PANEL).locator('.help-caption:visible');
    await expect(captions.first()).toBeVisible();
    // One x (±1px) for the whole tab
    await expect.poll(() => spread(captions, 'left')).toBeLessThanOrEqual(1);
});

Then('every sample of the help tab should end at the same x', async ({ page }) => {
    const samples = page.locator(PANEL).locator('.help-entry .help-sample:visible');
    await expect(samples.first()).toBeVisible();
    await expect.poll(() => spread(samples, 'right')).toBeLessThanOrEqual(1);
});

Then('no help sample should run into its caption', async ({ page }) => {
    const rows = page.locator(PANEL).locator('.help-entry:visible');
    await expect(rows.first()).toBeVisible();
    const crowded = await rows.evaluateAll(nodes => nodes.flatMap((row) => {
        const caption = row.querySelector('.help-caption');
        const sample = row.querySelector('.help-sample');
        if (!caption || !sample) { return [`${row.textContent ?? ''}: no sample or caption`]; }
        const captionFits = caption.scrollWidth <= caption.clientWidth + 1;
        const apart = caption.getBoundingClientRect().right <= sample.getBoundingClientRect().left;
        return captionFits && apart ? [] : [row.textContent ?? ''];
    }));
    expect(crowded).toEqual([]);
});

Then('the help\'s {string} section should read {string}', async ({ page }, title: string, expected: string) => {
    const section = page.locator(PANEL).locator('.help-section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await expect(section).toBeVisible();
    // What shows: the words for this pointer, without the rows it can't do
    const rows: string[] = [];
    for (const item of await section.locator('.help-item').all()) {
        if (!await item.isVisible()) { continue; }
        const caption = await item.locator('.help-caption').innerText();
        const sample = await item.locator('.help-sample').innerText();
        rows.push(`${caption}: ${sample}`);
    }
    expect(rows.join(', ')).toBe(expected);
});

Then('the {string} help row\'s explanation should not say {string}', async ({ page }, caption: string, words: string) => {
    const more = entry(page, caption).locator('.help-more');
    await expect(more).toBeVisible();
    const text = await more.innerText();
    expect(text).not.toContain(words);
});
const ROW_FIGURE = `${PANEL} .help-row-figure`;

Then('the help\'s {string} should be one row under the headers {string}', async ({ page }, title: string, headers: string) => {
    const figure = page.locator(ROW_FIGURE);
    await expect(figure).toBeVisible();
    await expect(figure.locator('figcaption')).toHaveText(title, { ignoreCase: true });
    await expect(page.locator(PANEL).locator('.help-section--row')).toBeHidden();
    const shown = await figure.locator('.help-cell-heading').allInnerTexts();
    expect(shown.map(text => text.trim()).filter(Boolean)).toEqual(headers.toUpperCase().split(', '));
    const tops = await figure.locator('.help-cell-sample').evaluateAll(cells => new Set(cells.map(cell => Math.round(cell.getBoundingClientRect().top))).size);
    expect(tops).toBe(1);
});

Then('each caption of the help\'s row should sit under its own cell, with a line up to it', async ({ page }) => {
    const misplaced = await page.locator(ROW_FIGURE).locator('.help-cell').evaluateAll(cells => cells.flatMap((cell) => {
        const sample = cell.querySelector('.help-cell-sample')?.getBoundingClientRect();
        const caption = cell.querySelector('.help-cell-caption');
        if (!sample || !caption) { return ['missing']; }
        const box = caption.getBoundingClientRect();
        const line = getComputedStyle(caption, '::before');
        const fits = caption.scrollWidth <= caption.clientWidth + 1 && box.left >= sample.left - 1 && box.right <= sample.right + 1;
        return fits && box.top >= sample.bottom && line.content !== 'none' && Number.parseFloat(line.height) > 0 ? [] : [caption.textContent];
    }));
    expect(misplaced).toEqual([]);
});