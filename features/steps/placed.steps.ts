/**
 * Step definitions for the galleries' Placed filter (ADR-058): what players
 * saw placed in the world, and the Map view drawing each where it is, as
 * itself (an item as the game draws it, a picture as its thumbnail)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';
import { leaveSearchFields } from './helpers/search-fields';

/** The galleries' elements, by the words the steps use */
const GALLERIES = { collectables: '#collectables-page', 'map art': '#map-art-page' } as const;

/**
 * Choose an option of a gallery's filter
 * @param page - Page
 * @param gallery - The gallery's element
 * @param label - The option's label, at its start
 * @param touch - Tap it instead of clicking
 */
async function chooseShow(page: Page, gallery: string, label: RegExp, touch = false): Promise<void> {
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    const option = page.locator(`${gallery} .dialog-segment`, { hasText: label });
    await (touch ? option.tap() : option.click());
    await expect(option).toHaveAttribute('aria-checked', 'true');
}

/**
 * What was placed, on the map, by its name
 * @param page - Page
 * @param name - What it is
 * @returns Its tile's picture
 */
function placedTile(page: Page, name: string): Locator {
    return page.locator(`#map-dialog .placed-marker-picture[aria-label=${JSON.stringify(name)}]`);
}

When('I show only the collectables placed in the world', async ({ page }) => {
    await chooseShow(page, GALLERIES.collectables, /^Placed/u);
});

When('I show only the map art placed in the world', async ({ page }) => {
    await chooseShow(page, GALLERIES['map art'], /^Placed/u);
});

When('I show every collectable', async ({ page }) => {
    await chooseShow(page, GALLERIES.collectables, /^All/u);
});

When('I tap Placed on the collectables\' filter', async ({ page }) => {
    await chooseShow(page, GALLERIES.collectables, /^Placed/u, true);
});

Then('the map draws {string} as the game draws it', async ({ page }, name: string) => {
    await expect(placedTile(page, name).locator('.item-icon-layer').first()).toBeAttached();
});

When('I mark the drawn {string} on the map', async ({ page }, name: string) => {
    await placedTile(page, name).first().evaluate((slot) => {
        slot.dataset['marked'] = 'true';
        slot.closest<HTMLElement>('.placed-marker')?.setAttribute('data-old-marker', 'true');
    });
});

Then('the map still shows the drawn {string} I marked, not drawn again', async ({ page }, name: string) => {
    // A new marker, the same drawing moved onto it: nothing fetched or painted again
    const moved = page.locator('#map-dialog .placed-marker:not([data-old-marker])').locator(`.placed-marker-picture[data-marked="true"][aria-label=${JSON.stringify(name)}]`);
    await expect(moved.locator('.item-icon-layer').first()).toBeAttached();
});

Then('the map draws {string} by its first letter', async ({ page }, name: string) => {
    await expect(placedTile(page, name).locator('.item-icon-letter')).toHaveText(name.charAt(0));
});

Then('the map draws the picture {string}', async ({ page }, name: string) => {
    // Painted from its colours once the map shows it
    await expect(placedTile(page, name).locator('canvas[data-shown="true"]')).toBeAttached();
});

When('I click the placed {string} on the map', async ({ page }, name: string) => {
    // An item in a shop and in a frame shows twice: either leads to it
    await placedTile(page, name).first().click();
});

When('I tap the placed {string} on the map', async ({ page }, name: string) => {
    await placedTile(page, name).first().tap();
});

Then('the map draws {string} at {int} places', async ({ page }, name: string, count: number) => {
    await expect(placedTile(page, name)).toHaveCount(count);
});

Then('the Collectables view shows {string} in front of me, its place button focused', async ({ page }, name: string) => {
    await expect(page).toHaveURL(/#collectables$/u);
    const card = page.locator(`${GALLERIES.collectables} .collectable`, { has: page.locator('.collectable-name', { hasText: new RegExp(`^${name}$`, 'u') }) });
    await expect(card).toBeInViewport();
    await expect(card).toHaveClass(/collectable--found/u);
    await expect(card.locator('.collectable-place-button')).toBeFocused();
});
