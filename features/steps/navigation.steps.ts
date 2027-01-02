/**
 * Navigation start-up and multi-world player movement step definitions
 */
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import {
    expectPlayerCentered,
    openNavigateTab,
    startNavigation,
    trackTileWorlds,
    waitForPlayerPosition,
} from './helpers/navigation';

const SELECTOR_NAV_DIALOG_OPEN = '#nav-dialog[open]';
const SELECTOR_PLAYER_NAME_INPUT = '#player-name-input';

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is loaded with shops in overworld and nether', async ({ page, playerMock }) => {
    await setupPlayerApiMock(page, playerMock);
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);

    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given(String.raw`player {string} is in the overworld at \({int}, {int})`, ({ playerMock }, playerName: string, x: number, z: number) => {
    playerMock.state.name = playerName;
    playerMock.moveToOverworld(x, z);
});

Given(String.raw`player {string} is in the nether at \({int}, {int})`, ({ playerMock }, playerName: string, x: number, z: number) => {
    playerMock.state.name = playerName;
    playerMock.moveToNether(x, z);
});

Given('I open the navigation dialog with items from both worlds', async ({ page, tileRequests }) => {
    // The Emerald shop (gives Emerald, costs Diamond) at 100,64,200 and the only Netherite trade
    await page.locator('.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]').click();
    await page.locator('.trade-row').filter({ hasText: 'Netherite' }).locator('.add-to-cart-btn').click();

    trackTileWorlds(page, tileRequests);
    await startNavigation(page);
    await expect.poll(() => tileRequests.length, { message: 'tile requests' }).toBeGreaterThan(0);
});

Given('I enter {string} as my player name', async ({ page }, playerName: string) => {
    await openNavigateTab(page);
    await page.locator(SELECTOR_PLAYER_NAME_INPUT).fill(playerName);
});

Given('the player name input is empty', async ({ page }) => {
    await openNavigateTab(page);
    await page.locator(SELECTOR_PLAYER_NAME_INPUT).fill('');
});

Given('I start navigation as {string}', async ({ page, tileRequests }, playerName: string) => {
    trackTileWorlds(page, tileRequests);
    await startNavigation(page, playerName);
    await expect.poll(() => tileRequests.length, { message: 'tile requests' }).toBeGreaterThan(0);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I click {string}', async ({ page }, buttonText: string) => {
    const buttonSelectors: Record<string, string> = {
        'Start Navigation': '#start-navigation'
    };
    const selector = buttonSelectors[buttonText];
    await (selector ? page.locator(selector) : page.getByRole('button', { name: buttonText })).click();
});

When(String.raw`player moves to the nether at \({int}, {int})`, async ({ page, playerMock, tileRequests }, x: number, z: number) => {
    // Portal crossings are detected against the previous position, so let the app apply the current one first
    await waitForPlayerPosition(page, playerMock.state.position);
    tileRequests.length = 0;
    playerMock.moveToNether(x, z);
});

When(String.raw`player moves to the overworld at \({int}, {int})`, async ({ page, playerMock, tileRequests }, x: number, z: number) => {
    await waitForPlayerPosition(page, playerMock.state.position);
    tileRequests.length = 0;
    playerMock.moveToOverworld(x, z);
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the cart dialog should close', async ({ page }) => {
    await expect(page.locator('#cart-dialog')).toBeHidden();
});

Then('the navigation dialog should open', async ({ page }) => {
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeVisible();
});

Then('the map should be centered on the player position', async ({ page }) => {
    await expectPlayerCentered(page);
});

Then('player position polling should begin', async ({ page }) => {
    await waitForPlayerPosition(page);
});

Then('I should see an error about missing player name', async ({ page }) => {
    // The app keeps the dialog open and puts the cursor in the empty name field
    await expect(page.locator(SELECTOR_PLAYER_NAME_INPUT)).toBeFocused();
});

Then('navigation should not start', async ({ page }) => {
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeHidden();
    await expect(page.locator('#cart-dialog')).toBeVisible();
});
