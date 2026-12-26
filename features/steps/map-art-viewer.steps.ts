/**
 * Step definitions for the Map Art viewer (ADR-049 section 10): a photo full
 * screen, gone through with ‹ › or the arrow keys, closed with Escape or ✕,
 * by mouse, keyboard and touch
 */
import { readFile } from 'node:fs/promises';

import { expect, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { mockMapArt, PAGE, photo, type Place, plain, SUNSET, VIEWER } from './helpers/map-art';

Given('players sent {string} from a shop and {string} on its own, but the picture of {string} is gone', async ({ page }, linked: string, alone: string, gone: string) => {
    const chess = plain(29 * 4 + 1);
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: linked, pictures: [SUNSET] }], [
        { picture: chess, name: alone, seen: { x: 812, y: 70, z: -1204, world: 'overworld' } },
        { picture: SUNSET, name: linked },
    ], [], { missing: [gone === linked ? SUNSET : chess] });
});

When('I open the photo {string} with the keyboard', async ({ page }, name: string) => {
    await photo(page, name).locator('.map-art-photo-open').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(VIEWER)).toBeVisible();
});

When('I tap the photo {string}', async ({ page }, name: string) => {
    await photo(page, name).locator('.map-art-photo-open').tap();
    await expect(page.locator(VIEWER)).toBeVisible();
});

When('I go to the previous photo', async ({ page }) => {
    await page.keyboard.press('ArrowLeft');
});

When('I press Enter again', async ({ page }) => {
    await page.keyboard.press('Enter');
});

/**
 * Item frames in a row, one block apart
 * @param count - How many
 * @param z - Their row
 * @returns The places
 */
function frames(count: number, z: number): Place[] {
    return Array.from({ length: count }, (_unused, at) => ({ x: 100 + at, y: 64, z, world: 'overworld' }));
}

Given('players sent {string} seen in {int} item frames and {string} seen in {int}', async ({ page }, first: string, firstCount: number, second: string, secondCount: number) => {
    await mockMapArt(page, [], [
        { picture: plain(29 * 4 + 1), name: second, places: frames(secondCount, 20) },
        { picture: SUNSET, name: first, places: frames(firstCount, 10) },
    ]);
});

When('I show the viewer\'s older places', async ({ page }) => {
    await page.locator(`${VIEWER} .map-art-more`).click();
});

Then('the viewer shows {int} places and offers {string}', async ({ page }, count: number, toggle: string) => {
    const places = page.locator(`${VIEWER} .map-art-card-section`).first().locator('li .map-art-row-text').filter({ visible: true });
    await expect(places).toHaveCount(count);
    await expect(page.locator(`${VIEWER} .map-art-more`)).toHaveText(toggle);
    await expect(page.locator(`${VIEWER} .map-art-more`)).toHaveAttribute('aria-expanded', String(toggle === 'Show fewer'));
});

When(/^I (click|tap) the viewer's "(Next picture|Previous picture|Close)" button$/u, async ({ page }, how: unknown, label: unknown) => {
    const button = page.locator(VIEWER).getByRole('button', { name: String(label), exact: true });
    await (how === 'tap' ? button.tap() : button.click());
});

When('I press Escape in the viewer', async ({ page }) => {
    await page.keyboard.press('Escape');
});

Then('the viewer is closed, over the Map Art page', async ({ page }) => {
    await expect(page.locator(VIEWER)).toBeHidden();
    await expect(page.locator(PAGE)).toBeVisible();
    await expect(page).toHaveURL(/#map-art$/u);
});

Then('the photo {string} has the focus', async ({ page }, name: string) => {
    await expect(photo(page, name).locator('.map-art-photo-open')).toBeFocused();
});

Then('the viewer offers no previous or next picture', async ({ page }) => {
    await expect(page.locator(`${VIEWER} .map-art-viewer-title`)).toBeVisible();
    await expect(page.locator(`${VIEWER} .map-art-viewer-step`)).toHaveCount(0);
});

When('I show the shop that sells it on the map', async ({ page }) => {
    await page.locator(`${VIEWER} .map-art-shop`).click();
});

When('I press Enter on the viewer\'s {string}', async ({ page }, label: string) => {
    const link = page.locator(VIEWER).getByRole('button', { name: new RegExp(`^${label.replace(' →', '')}`, 'u') });
    await link.focus();
    await page.keyboard.press('Enter');
});

When('I add it to the cart from the viewer', async ({ page }) => {
    await page.locator(VIEWER).getByRole('button', { name: /^Add .+ to the cart$/u }).click();
});

Then('the viewer says it is in the cart', async ({ page }) => {
    const button = page.locator(`${VIEWER} .map-art-add`);
    await expect(button).toHaveText('\u2713 In cart');
    await expect(button).toBeDisabled();
});

Then('the viewer says nobody said where it hangs', async ({ page }) => {
    await expect(page.locator(`${VIEWER} .map-art-card-none`)).toHaveText('Nobody said where it hangs yet.');
});

Then('the viewer\'s buttons are at least {int} pixels', async ({ page }, pixels: number) => {
    for (const label of ['Close', 'Download PNG', 'Next picture', 'Previous picture']) {
        const box = await page.locator(VIEWER).getByRole('button', { name: label, exact: true }).boundingBox();
        expect(Math.min(box?.width ?? 0, box?.height ?? 0), label).toBeGreaterThanOrEqual(pixels);
    }
});

/**
 * Run a download action and assert that a valid PNG with the expected file name is saved
 * @param page - Playwright page
 * @param action - User action that triggers the download
 * @param filename - Expected suggested file name
 */
async function expectPngDownload(page: Page, action: () => Promise<void>, filename: string): Promise<void> {
    const [download] = await Promise.all([page.waitForEvent('download'), action()]);
    expect(download.suggestedFilename()).toBe(filename);
    const savedPath = await download.path();
    expect(savedPath).toBeTruthy();
    const bytes = await readFile(savedPath ?? '');
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4E, 0x47]);
}

Then(/^the viewer's download button is (enabled|disabled)$/u, async ({ page }, state: string) => {
    const button = page.locator(VIEWER).getByRole('button', { name: 'Download PNG', exact: true });
    if (state === 'disabled') {
        await expect(button).toBeDisabled();
    } else {
        await expect(button).toBeEnabled();
    }
});

Then('clicking the viewer\'s download button saves {string}', async ({ page }, filename: string) => {
    const button = page.locator(VIEWER).getByRole('button', { name: 'Download PNG', exact: true });
    await expect(button).toBeEnabled();
    await expectPngDownload(page, async () => { await button.click(); }, filename);
});

Then('pressing Enter on the viewer\'s download button saves {string}', async ({ page }, filename: string) => {
    const button = page.locator(VIEWER).getByRole('button', { name: 'Download PNG', exact: true });
    await expect(button).toBeEnabled();
    await button.focus();
    await expectPngDownload(page, async () => { await page.keyboard.press('Enter'); }, filename);
});

Then('the viewer\'s details hold all they list', async ({ page }) => {
    const info = page.locator(`${VIEWER} .map-art-viewer-info`);
    await expect(info.locator('.map-art-all-places')).toBeVisible();
    // Its own box reaches past its last line: nothing hangs out of it over the dark stage
    const [box, last] = await Promise.all([info.boundingBox(), info.locator('.map-art-card-section').last().boundingBox()]);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThanOrEqual((last?.y ?? 0) + (last?.height ?? 0));
});

When('I press {string} in the viewer', async ({ page }, key: string) => {
    await page.keyboard.press(key);
});

Then("the viewer's picture is zoomed in", async ({ page }) => {
    await expect(page.locator(`${VIEWER} .map-art-viewer-zoom`)).toBeVisible();
    await expect(page.locator(`${VIEWER} .map-art-viewer-frame`)).toHaveCSS('transform', /matrix/u);
});

Then("the viewer's picture is fitted", async ({ page }) => {
    await expect(page.locator(`${VIEWER} .map-art-viewer-zoom`)).toBeHidden();
    await expect(page.locator(`${VIEWER} .map-art-viewer-frame`)).toHaveCSS('transform', 'none');
});
