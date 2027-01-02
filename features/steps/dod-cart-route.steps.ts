/**
 * Step definitions of the touch and keyboard scenarios of the route (its
 * timeline and modes) and the round trips of the Opportunities dialog
 * (Definition of done, AGENTS.md)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';
import { expectAtLeastTall, tabTo } from './helpers/dod-cart';
import { swipeAcross } from './helpers/touch';

const FLIPS_DIALOG = '#flips-dialog';

const flipButton = (page: Page): Locator => page.locator('.flip-card').first().locator('.flip-add');

// ============================================================================
// Round trips
// ============================================================================

When('I press the right arrow on the Bargains tab', async ({ page }) => {
    const tab = page.locator(FLIPS_DIALOG).getByRole('tab', { name: 'Bargains' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await tabTo(page, tab);
    await page.keyboard.press('ArrowRight');
});

Then(/^the Round trips tab should be selected( and focused)?$/u, async ({ page }, focused: unknown) => {
    const tab = page.locator(FLIPS_DIALOG).getByRole('tab', { name: 'Round trips' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#flips-body')).toBeVisible();
    if (focused) { await expect(tab).toBeFocused(); }
});

When('I press Tab until the flip\'s cart button has the focus', async ({ page }) => {
    await tabTo(page, flipButton(page));
});

Then('the flip\'s cart button should have the focus, reading {string}', async ({ page }, text: string) => {
    await expect(flipButton(page)).toHaveText(text);
    await expect(flipButton(page)).toBeFocused();
});

When('I swipe left on the Opportunities dialog', async ({ page }) => {
    // The swipe is wired once its code has loaded
    await expect(page.locator(`${FLIPS_DIALOG} .flips-content`)).toHaveClass(/tab-slide-host/u);
    await swipeAcross(page, page.locator('#bargains-body'), -240);
});

Then('the flip\'s cart button should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    await expectAtLeastTall([flipButton(page)], pixels);
});

When('I tap the flip\'s cart button', async ({ page }) => {
    await flipButton(page).tap();
    await expect(flipButton(page)).toHaveText('✓ In cart');
});

// ============================================================================
// The route's timeline
// ============================================================================

When('I tap the {string} tab of the cart', async ({ page }, name: string) => {
    const tab = page.locator('#cart-dialog').getByRole('tab', { name, exact: true });
    await tab.tap();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
});

/**
 * A stop of the route's timeline, by its shop
 * @param page - Page
 * @param shop - The shop's name
 * @returns The stop's row
 */
function stopOf(page: Page, shop: string): Locator {
    const escaped = shop.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    const name = new RegExp(String.raw`^\s*${escaped}\s*$`, 'u');
    return page.locator('#nav-timeline .timeline-stop').filter({ has: page.locator('.stop-shop', { hasText: name }) });
}

Then('the dots of the route\'s stops should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    const dots = await page.locator('#nav-timeline .timeline-dot').all();
    expect(dots.length).toBeGreaterThan(1);
    await expectAtLeastTall(dots, pixels);
});

When('I tap the dot of the stop {string}', async ({ page }, shop: string) => {
    await expect(stopOf(page, shop)).toHaveCount(1);
    await stopOf(page, shop).locator('.timeline-dot').tap();
});

When('I tap the stop {string}', async ({ page }, shop: string) => {
    await stopOf(page, shop).locator('.timeline-content').tap();
});

// ============================================================================
// The route's mode
// ============================================================================

const modeControl = (page: Page): Locator => page.locator('#route-mode');

Then('the route\'s mode buttons should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    const segments = await modeControl(page).getByRole('radio').all();
    expect(segments).toHaveLength(2);
    await expectAtLeastTall(segments, pixels);
});

When('I tap {string} in the route\'s mode', async ({ page }, label: string) => {
    const segment = modeControl(page).getByRole('radio', { name: label, exact: true });
    await segment.tap();
    await expect(segment).toHaveAttribute('aria-checked', 'true');
});
