/**
 * Step definitions for the Map view's layers (ADR-058 §2a): its Layers menu
 * turns players, shops and the galleries' items on and off, and chooses which
 * of a gallery's items show (In shops, Placed, All)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';

const TOGGLE = '#map-layers .map-layers-toggle';
const PANEL = '#map-layers-panel';
const FIT = `${PANEL} .map-layers-fit`;

/**
 * A layer's switch in the open menu
 * @param page - Page
 * @param label - The layer's name
 * @returns Its checkbox
 */
function layerSwitch(page: Page, label: string): Locator {
    return page.locator(`${PANEL} .map-layer`, { hasText: new RegExp(`^${label}$`, 'u') }).locator('input');
}

/**
 * A gallery layer's choice in the open menu
 * @param page - Page
 * @param label - The layer's name
 * @param choice - In shops, Placed or All
 * @returns Its option
 */
function layerChoice(page: Page, label: string, choice: string): Locator {
    return page.locator(`${PANEL} [role="radiogroup"][aria-label="Which ${label.toLowerCase()} the map shows"] [role="radio"]`, { hasText: new RegExp(`^${choice}`, 'u') });
}

/**
 * Open the Layers menu, unless it is open
 * @param page - Page
 * @param touch - Tap its button instead of clicking
 */
async function openLayers(page: Page, touch = false): Promise<void> {
    const toggle = page.locator(TOGGLE);
    if (await toggle.getAttribute('aria-expanded') !== 'true') { await (touch ? toggle.tap() : toggle.click()); }
    await expect(page.locator(PANEL)).toBeVisible();
}

When('I show the {string} layer on the map as {string}', async ({ page }, label: string, choice: string) => {
    await openLayers(page);
    await layerChoice(page, label, choice).click();
    await expect(layerSwitch(page, label)).toBeChecked();
});

When('I tap {string} of the {string} layer on the map', async ({ page }, choice: string, label: string) => {
    await openLayers(page, true);
    await layerChoice(page, label, choice).tap();
    await expect(layerSwitch(page, label)).toBeChecked();
});

When('I turn the {string} layer off', async ({ page }, label: string) => {
    await openLayers(page);
    await layerSwitch(page, label).uncheck();
});

When('I turn the {string} layer on', async ({ page }, label: string) => {
    await openLayers(page);
    await layerSwitch(page, label).check();
});

When('I show all on the map', async ({ page }) => {
    await openLayers(page);
    await page.locator(FIT).click();
    await expect(page.locator(PANEL)).toBeHidden();
});

When('I tap Show all in the Layers menu', async ({ page }) => {
    await openLayers(page, true);
    await page.locator(FIT).tap();
    await expect(page.locator(PANEL)).toBeHidden();
});

When('I open the map\'s Layers menu with the keyboard', async ({ page }) => {
    await page.locator(TOGGLE).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(PANEL)).toBeVisible();
});

When('I press {string} on the choice of the {string} layer', async ({ page }, key: string, label: string) => {
    await page.locator(`${PANEL} [role="radiogroup"][aria-label="Which ${label.toLowerCase()} the map shows"] [aria-checked="true"]`).focus();
    await page.keyboard.press(key);
});

When('I press Space on the {string} layer\'s switch', async ({ page }, label: string) => {
    await layerSwitch(page, label).focus();
    await page.keyboard.press('Space');
});

Then('the {string} layer shows {string} on the map', async ({ page }, label: string, choice: string) => {
    await expect(layerSwitch(page, label)).toBeChecked();
    await expect(layerChoice(page, label, choice)).toHaveAttribute('aria-checked', 'true');
});

Then('the map\'s title counts {string}', async ({ page }, counted: string) => {
    await expect(page.locator('#map-title')).toHaveText(new RegExp(`(: |, )${counted}(,|$)`, 'u'));
});

Then('the map shows no collectables or pictures', async ({ page }) => {
    await expect(page.locator('#map-dialog .placed-marker')).toHaveCount(0);
});

Then('the player {string} is on the map', async ({ page }, name: string) => {
    await expect(page.locator(`#map-container .leaflet-player-marker[data-player="${name}"]`)).toBeVisible();
});

Then('no player is on the map', async ({ page }) => {
    await expect(page.locator('#map-container .leaflet-player-marker')).toHaveCount(0);
});

Then('the map hides the floating dot legend', async ({ page }) => {
    await expect(page.locator('#map-dialog .map-legend')).toHaveCount(0);
});

Then('the Layers menu shows the dot colours next to {string} and {string}', async ({ page }, playerLabel: string, adminLabel: string) => {
    await openLayers(page);
    const playerDot = page.locator(`${PANEL} .map-layer`, { hasText: new RegExp(`^${playerLabel}$`, 'u') }).locator('.map-layer-dot--player');
    const adminDot = page.locator(`${PANEL} .map-layer`, { hasText: new RegExp(`^${adminLabel}$`, 'u') }).locator('.map-layer-dot--admin');
    await expect(playerDot).toBeVisible();
    await expect(adminDot).toBeVisible();
    await expect(playerDot).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(adminDot).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

When('I press Tab on the map', async ({ page }) => {
    await page.locator('#map-container').focus();
    await page.keyboard.press('Tab');
});

Then('the Layers button has the focus', async ({ page }) => {
    // Its markers are no tab stops: neither the players nor the pin of a shop not selected
    await expect(page.locator(TOGGLE)).toBeFocused();
});

Then('the Layers menu is closed, its button focused', async ({ page }) => {
    await expect(page.locator(PANEL)).toBeHidden();
    await expect(page.locator(TOGGLE)).toBeFocused();
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-expanded', 'false');
});

Then('the Map view still shows', async ({ page }) => {
    await expect(page).toHaveURL(/#map$/u);
    await expect(page.locator('#map-dialog')).toBeVisible();
});

Then('the Layers menu\'s button and choices are at least 44 pixels tall', async ({ page }) => {
    const heights = await page.locator(`${TOGGLE}, ${PANEL} .map-layer, ${PANEL} [role="radio"], ${FIT}`).evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(3);
    for (const height of heights) { expect(height).toBeGreaterThanOrEqual(44); }
});

When('I tap the {string} layer', async ({ page }, label: string) => {
    await openLayers(page, true);
    await page.locator(`${PANEL} .map-layer`, { hasText: new RegExp(`^${label}$`, 'u') }).tap();
});

async function countDrawnShops(page: Page, selector: string): Promise<number> {
    return page.locator(selector).evaluateAll(elements =>
        elements.reduce((total, element) => total + 1 + Number((element as HTMLElement).dataset['behind'] ?? 0), 0),
    );
}

Then('the map draws {int} player shop(s) and {int} admin shop(s)', async ({ page }, players: number, admins: number) => {
    // Virtualized dots represent overlapping shops via data-behind on the visible leader (ADR-070)
    await expect.poll(() => countDrawnShops(page, '#map-container .shop-dot-marker--player')).toBe(players);
    await expect.poll(() => countDrawnShops(page, '#map-container .shop-dot-marker--admin')).toBe(admins);
});

Then('the player shops\' dots are white and the admin shops\' black', async ({ page }) => {
    await expect(page.locator('#map-container .shop-dot-marker--player .shop-dot').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('#map-container .shop-dot-marker--admin .shop-dot').first()).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

Then('the collectables\' filter is on {string}', async ({ page }, choice: string) => {
    await expect(page.locator('#collectables-page [aria-label="Show"] .dialog-segment[aria-checked="true"]')).toHaveText(new RegExp(`^${choice}`, 'u'));
});

Then('every placed map art canvas on the map is at most {int} pixels wide and tall', async ({ page }, maxSize: number) => {
    const sizes = await page.locator('#map-dialog .placed-marker-picture canvas').evaluateAll(elements =>
        elements.map(canvas => ({ width: (canvas as HTMLCanvasElement).width, height: (canvas as HTMLCanvasElement).height })),
    );
    expect(sizes.length).toBeGreaterThan(0);
    for (const { width, height } of sizes) {
        expect(width).toBeLessThanOrEqual(maxSize);
        expect(height).toBeLessThanOrEqual(maxSize);
    }
});
