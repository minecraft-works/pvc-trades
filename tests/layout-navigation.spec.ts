/**
 * Layout of the navigation dialog: its buttons must not cover Leaflet's controls.
 * Tests hit-testing (elementFromPoint) rather than screenshots.
 */

import type { Page } from '@playwright/test';

import { expect, test } from './helpers/global-setup';
import { MOBILE_VIEWPORT, setupMockRoutes, showAllTrades, VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';
import { createPlayerMock, setupPlayerApiMock } from './helpers/player-mocks';

/** Controls that must be clickable: the element hit at their centre is the control itself */
const CONTROLS = ['.leaflet-control-zoom-in', '.leaflet-control-zoom-out', '#nav-follow-toggle', '#nav-view-mode-toggle', '#close-nav'];

async function openNavigationDialog(page: Page): Promise<void> {
    await setupMockRoutes(page);
    await setupPlayerApiMock(page, createPlayerMock());
    await page.goto('./');
    await waitForAppReady(page);
    await showAllTrades(page);
    await page.locator('.add-to-cart-btn').first().click();
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('#player-name-input').fill('TestPlayer');
    await page.locator('#start-navigation').click();
    await expect(page.locator('#nav-dialog[open]')).toBeVisible();
    await expect(page.locator('#nav-dialog-map-container .leaflet-control-zoom-out')).toBeVisible();
}

/**
 * Selector of the control hit at the centre of each control, or of whatever covers it
 * @param page - Playwright page
 * @returns For each control, itself when hit at its centre, else what was hit
 */
async function hitAtControlCentres(page: Page): Promise<Record<string, string>> {
    return page.evaluate((selectors) => {
        const hits: Record<string, string> = {};
        for (const selector of selectors) {
            const element = document.querySelector(`#nav-dialog ${selector}`);
            if (!element) { hits[selector] = 'missing'; continue; }
            const box = element.getBoundingClientRect();
            const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            hits[selector] = hit && element.contains(hit) ? selector : hit?.id || hit?.className.toString() || 'nothing';
        }
        return hits;
    }, CONTROLS);
}

for (const [name, viewport] of [['desktop', VIEWPORT], ['mobile', MOBILE_VIEWPORT]] as const) {
    test(`navigation dialog buttons do not cover the zoom controls (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await openNavigationDialog(page);

        const hits = await hitAtControlCentres(page);
        expect(hits).toEqual(Object.fromEntries(CONTROLS.map(selector => [selector, selector])));
    });
}
