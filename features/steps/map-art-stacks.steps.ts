/**
 * Step definitions for stacks of near copies (ADR-049 section 17): photos a
 * few pixels apart show as one stack, the viewer steps through its copies and
 * marks what differs, and a trusted player unstacks or stacks them in Arrange
 */
import { expect, type Locator } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { mockMapArt, PAGE, photo, SUNSET_AND_COPIES, VIEWER, WATER_AND_FIRE } from './helpers/map-art';
import { syncRequests } from './helpers/map-art-sync';

/** The map marker colour (styles/base.css `--color-map-marker`): how a difference is marked */
const MARKER = [0x4F, 0xC3, 0xF7];

Given('players sent {string} and two near copies of it, and three pictures of water', async ({ page }, name: string) => {
    // The original is the one picture of SUNSET_AND_COPIES that is no copy
    expect(SUNSET_AND_COPIES.map(copy => copy.name), 'the original and its near copies').toContain(name);
    expect(SUNSET_AND_COPIES, 'an original and two near copies').toHaveLength(3);
    await mockMapArt(page, [], [...SUNSET_AND_COPIES, ...WATER_AND_FIRE.filter(({ name: picture }) => picture.startsWith('Water'))]);
});

Then('{string} shows as a stack of {int}, and its copies have no photo of their own', async ({ page }, name: string, size: number) => {
    const stacked = photo(page, name);
    await expect(stacked).toHaveAttribute('data-copies', String(size));
    await expect(stacked.locator('.map-art-photo-copies')).toHaveText(`\u00D7${String(size)}`);
    await expect(stacked.locator('.map-art-photo-open')).toHaveAccessibleName(`${name}, ${String(size)} near copies`);
    for (const copy of SUNSET_AND_COPIES) {
        if (copy.name === name) { continue; }
        await expect(photo(page, copy.name)).toHaveCount(0);
    }
});

Then('the viewer says {string}', async ({ page }, text: string) => {
    await expect(page.locator(`${VIEWER} .map-art-copies-count`)).toHaveText(text);
});

Then('the viewer says {string} and shows {string}', async ({ page }, text: string, name: string) => {
    await expect(page.locator(`${VIEWER} .map-art-copies-count`)).toHaveText(text);
    await expect(page.locator(`${VIEWER} .map-art-viewer-title`)).toHaveText(name);
});

When('I choose {string} in the viewer', async ({ page }, label: string) => {
    await page.locator(VIEWER).getByRole('button', { name: label, exact: true }).click();
});

When('I tap {string} in the viewer', async ({ page }, label: string) => {
    await page.locator(VIEWER).getByRole('button', { name: label, exact: true }).tap();
});

When('I press the down arrow in the viewer', async ({ page }) => {
    await page.keyboard.press('ArrowDown');
});

When('I press the up arrow in the viewer', async ({ page }) => {
    await page.keyboard.press('ArrowUp');
});

Then('the pixels where the copy differs from the original are marked, the rest dimmed', async ({ page }) => {
    await expect(page.locator(VIEWER).getByRole('button', { name: 'Mark differences' })).toHaveAttribute('aria-pressed', 'true');
    const canvas = page.locator(`${VIEWER} canvas.map-art-viewer-picture[data-shown]`);
    // The copy's first 40 pixels differ from the original; the middle doesn't
    const pixel = (x: number, y: number): Promise<number[]> => canvas.evaluate((element, at) => {
        const context = element instanceof HTMLCanvasElement ? element.getContext('2d') : undefined;
        return [...(context?.getImageData(at.x, at.y, 1, 1).data ?? [])].slice(0, 3);
    }, { x, y });
    await expect.poll(() => pixel(0, 0)).toEqual(MARKER);
    const middle = await pixel(64, 64);
    expect(Math.max(...middle)).toBeLessThan(110);
});

Then('the viewer\'s copy buttons are at least {int} pixels high', async ({ page }, size: number) => {
    const buttons: Locator = page.locator(`${VIEWER} .map-art-viewer-copies button`);
    await expect(buttons).toHaveCount(3);
    for (const box of await buttons.evaluateAll(all => all.map(button => button.getBoundingClientRect().height))) {
        expect(box).toBeGreaterThanOrEqual(size);
    }
});

When('I choose {string} on the photo {string}', async ({ page }, label: string, name: string) => {
    await photo(page, name).getByRole('button', { name: label, exact: true }).click();
});

Then('the pictures the game mod sent show as one stack of {int}', async ({ page }, size: number) => {
    // Sent within the same moment: either may be in front
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveCount(1);
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveAttribute('data-copies', String(size));
});

When('I choose {string} on the stack', async ({ page }, label: string) => {
    await page.locator(`${PAGE} .map-art-photo[data-copies]`).getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator(`${PAGE} .map-art-photo[data-copies]`)).toHaveCount(0);
});

Then('{string}, {string} and {string} each show on their own', async ({ page }, first: string, second: string, third: string) => {
    for (const name of [first, second, third]) {
        await expect(photo(page, name)).toHaveCount(1);
        await expect(photo(page, name)).not.toHaveAttribute('data-copies');
    }
});

Then('{string} and {string} each show on their own', async ({ page }, first: string, second: string) => {
    for (const name of [first, second]) {
        await expect(photo(page, name)).toHaveCount(1);
        await expect(photo(page, name)).not.toHaveAttribute('data-copies');
    }
});

Then('the sync Worker was told to set {int} photos apart', ({ page }, count: number) => {
    const change = syncRequests(page).stacked.at(-1);
    expect(change?.photos).toHaveLength(count);
    expect(change?.to).toBe('apart');
});

Then('the photo {string} holds {string} behind it, a stack of {int}', async ({ page }, front: string, copy: string, size: number) => {
    await expect(photo(page, front)).toHaveAttribute('data-copies', String(size));
    await expect(page.locator(`${PAGE} .map-art-photo-open[aria-label="${copy}"]`)).toHaveCount(0);
});

Then('the sync Worker was told to stack {int} photos', ({ page }, count: number) => {
    const change = syncRequests(page).stacked.at(-1);
    expect(change?.photos).toHaveLength(count);
    expect(change?.to).toMatch(/^[0-9a-f]{16}$/u);
});
