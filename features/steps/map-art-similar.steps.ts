/**
 * Step definitions for the Similar order's groups (ADR-049 sections 14 and
 * 15): each group starts a new line, and a trusted player moves photos
 * between groups by mouse, keyboard or touch
 */
import { expect, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { drag, groupOf, mockMapArt, namesIn, PAGE, photo, photoNames, WATER_AND_FIRE } from './helpers/map-art';
import { syncRequests } from './helpers/map-art-sync';

Given('players sent three pictures of water and three of fire, mixed', async ({ page }) => {
    await mockMapArt(page, [], WATER_AND_FIRE);
});

Given('players sent three pictures of water and three of fire, but their colours cannot be loaded', async ({ page }) => {
    await mockMapArt(page, [], WATER_AND_FIRE, [], { signaturesFail: true });
});

Then('the water pictures stand on a line of their own, and so do the fire pictures', async ({ page }) => {
    const lines = page.locator(`${PAGE} .map-art-photos`);
    await expect(lines).toHaveCount(2);
    const names = async (line: number): Promise<string> => {
        const shown = await lines.nth(line).locator('.map-art-photo-open').evaluateAll(photos => photos.map(open => open.getAttribute('aria-label') ?? ''));
        return shown.toSorted((a, b) => a.localeCompare(b)).join(', ');
    };
    // Drawn again after a change: poll until the lines are as expected, whichever comes first
    await expect.poll(async () => [await names(0), await names(1)].toSorted((a, b) => a.localeCompare(b)))
        .toEqual(['Fire 1, Fire 2, Fire 3', 'Water 1, Water 2, Water 3']);
    const [first, second] = [await lines.nth(0).boundingBox(), await lines.nth(1).boundingBox()];
    expect(second?.y ?? 0).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0));
});

Then('the photos stay newest first, on one line', async ({ page }) => {
    await expect.poll(() => photoNames(page)).toEqual(WATER_AND_FIRE.map(({ name }) => name));
    await expect(page.locator(`${PAGE} .map-art-photos`)).toHaveCount(1);
});

Then('the photos are on one line without group dividers', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-photos`)).toHaveCount(1);
    await expect(page.locator(`${PAGE} .map-art-group-divider`)).toHaveCount(0);
});

Then('a line with its count and colours sets the fire pictures apart', async ({ page }) => {
    const fire = groupOf(page, 'Fire 1');
    await expect(fire.locator('.map-art-group-pill')).toBeVisible();
    await expect(fire.locator('.map-art-group-count')).toHaveText('3 pictures');
    await expect(fire.locator('.map-art-group-dot').first()).toBeVisible();
    // The first group's line too: in the bar, between the filter and the order
    await expect(page.locator(`${PAGE} .map-art-group`).first().locator('.map-art-group-divider')).toBeVisible();
});

When('I arrange and drag {string} onto the fire pictures', async ({ page }, name: string) => {
    await waitForGroups(page);
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await drag(page, photo(page, name), groupOf(page, 'Fire 2').locator('.map-art-group-divider'));
});

Then('{string} stands with the fire pictures, in a group made by hand', async ({ page }, name: string) => {
    const group = groupOf(page, name);
    await expect.poll(() => namesIn(group)).toEqual(['Fire 1', 'Fire 2', 'Fire 3', name]);
    await expect(group).toHaveAttribute('data-by-hand', 'true');
    await expect(group.locator('.map-art-group-hand')).toHaveText('by hand');
});

Then('{string} stands in a group of its own, made by hand', async ({ page }, name: string) => {
    const group = groupOf(page, name);
    await expect.poll(() => namesIn(group)).toEqual([name]);
    await expect(group).toHaveAttribute('data-by-hand', 'true');
});

Then('the sync Worker was told to put those {int} maps in one group', ({ page }, count: number) => {
    const [move] = syncRequests(page).grouped;
    expect(move?.maps).toHaveLength(count);
    expect(move?.to).toMatch(/^[0-9a-f]{16}$/u);
});

Then('the sync Worker was told to let the colours group {int} map(s) again', ({ page }, count: number) => {
    const move = syncRequests(page).grouped.at(-1);
    expect(move?.maps).toHaveLength(count);
    expect(move?.to).toBeUndefined();
});

When('I ungroup the group of {string}', async ({ page }, name: string) => {
    await groupOf(page, name).locator('.map-art-group-ungroup').click();
});

Then('the Map Art page offers no Arrange', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-photo`).first()).toBeVisible();
    await expect(page.locator(`${PAGE} .map-art-arrange-toggle`)).toHaveCount(0);
    await expect(page.locator(`${PAGE} .map-art-card-select`).filter({ visible: true })).toHaveCount(0);
});

/**
 * Wait until the photos are drawn in their groups: a key pressed while they
 * are drawn again would go to a control that is gone
 * @param page - Page
 */
async function waitForGroups(page: Page): Promise<void> {
    await expect(page.locator(`${PAGE} .map-art-group`)).toHaveCount(2);
}

When('I turn on Arrange and pick {string} with the keyboard', async ({ page }, name: string) => {
    await waitForGroups(page);
    const toggle = page.locator(`${PAGE} .map-art-arrange-toggle`);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const pick = photo(page, name).locator('.map-art-card-select');
    await pick.focus();
    await page.keyboard.press('Space');
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
});

When('I turn on Arrange and tap the pick circle of {string}', async ({ page }, name: string) => {
    await waitForGroups(page);
    const toggle = page.locator(`${PAGE} .map-art-arrange-toggle`);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const pick = photo(page, name).locator('.map-art-card-select');
    await pick.tap();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
});

When('I pick {string}', async ({ page }, name: string) => {
    const pick = photo(page, name).locator('.map-art-card-select');
    await pick.click();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
});

When('I press Enter on Move here of the fire pictures', async ({ page }) => {
    await groupOf(page, 'Fire 2').locator('.map-art-group-move').focus();
    await page.keyboard.press('Enter');
});

When('I tap Move here of the fire pictures', async ({ page }) => {
    await groupOf(page, 'Fire 2').locator('.map-art-group-move').tap();
});

When('I choose {string} in the arrange bar', async ({ page }, label: string) => {
    await page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: label, exact: true }).click();
});

When('I arrange and choose {string} with nothing picked', async ({ page }, label: string) => {
    await page.locator(`${PAGE} .map-art-arrange-toggle`).click();
    await page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: label, exact: true }).click();
});

Then('{string} is still picked, and the arrange bar says {string}', async ({ page }, name: string, text: string) => {
    await expect(page.locator(`${PAGE} .map-art-arrange-toggle`)).toHaveAttribute('aria-pressed', 'true');
    await expect(photo(page, name).locator('.map-art-card-select')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`${PAGE} .map-art-arrange-count`)).toHaveText(text);
});

When('I turn on Arrange', async ({ page }) => {
    const toggle = page.locator(`${PAGE} .map-art-arrange-toggle`);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
});

When('I pick a visible picture and put it in a new group', async ({ page }) => {
    const hash = await page.evaluate(() => {
        const topBar = document.querySelector('#map-art-page .map-art-page-bar')?.getBoundingClientRect().bottom ?? 0;
        const bottomBar = document.querySelector('#map-art-page .map-art-arrange-bar')?.getBoundingClientRect().top ?? globalThis.innerHeight;
        const visible = [...document.querySelectorAll<HTMLElement>('#map-art-page .map-art-photo')].find((item) => {
            const rect = item.getBoundingClientRect();
            const mid = (rect.top + rect.bottom) / 2;
            return mid >= topBar && mid <= bottomBar;
        });
        return visible?.dataset['hash'] ?? '';
    });
    expect(hash).not.toBe('');
    await page.locator(`${PAGE} .map-art-photo[data-hash="${hash}"] .map-art-card-select`).click();
    await page.evaluate((moved) => { Object.assign(globalThis, { __movedHash: moved }); }, hash);
    await page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: 'New group', exact: true }).click();
});

Then('the arrange bar stands at the window\'s foot', async ({ page }) => {
    const bar = page.locator(`${PAGE} .map-art-arrange-bar`);
    await expect(bar).toBeInViewport();
    const [box, height] = [await bar.boundingBox(), await page.evaluate(() => globalThis.innerHeight)];
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(height);
});

Then('the arrange bar says {string} on one line', async ({ page }, text: string) => {
    const count = page.locator(`${PAGE} .map-art-arrange-count`);
    await expect(count).toHaveText(text);
    const [height, line] = await count.evaluate(element => [element.getBoundingClientRect().height, Number.parseFloat(getComputedStyle(element).lineHeight)]);
    expect(height).toBeLessThan((line ?? 0) * 1.5);
});

When('I press Enter on the arrange bar\'s {string}', async ({ page }, label: string) => {
    await page.locator(`${PAGE} .map-art-arrange-bar`).getByRole('button', { name: label, exact: true }).focus();
    await page.keyboard.press('Enter');
});

Then('Arrange is off, with the focus', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-arrange-bar`)).toBeHidden();
    const toggle = page.locator(`${PAGE} .map-art-arrange-toggle`);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toBeFocused();
});
