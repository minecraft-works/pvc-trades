/**
 * Layout and behaviour of the exchange rates, flips and map dialogs (Leaflet, player markers, backdrop).
 * Tests computed CSS and DOM rather than screenshots, to avoid false positives.
 */

import { expect, test } from './helpers/global-setup';
import { type LeafletWindow,MOBILE_VIEWPORT, setupMockRoutes, showAllTrades, VIEWPORT, waitForAppReady, waitForShopMap } from './helpers/layout-fixtures';

/**
 * The header buttons and the dialogs they open: Rates without a tab bar, Flips with its Round trips and Chains tabs
 * (ADR-047); Flips is wider on a desktop for its steps (ADR-036)
 */
const RATES_AND_FLIPS = [
    { button: '#open-rates', dialog: '#rates-dialog', heading: 'Exchange Rates', width: 900, tabs: [] },
    { button: '#open-flips', dialog: '#flips-dialog', heading: 'Flips', width: 900, tabs: ['Round trips', 'Chains'] },
] as const;

for (const { button, dialog: selector, heading, width, tabs } of RATES_AND_FLIPS) {
    test.describe(`CSS Layout - ${heading} Dialog`, () => {
        test.beforeEach(async ({ page }) => {
            await setupMockRoutes(page);
            await page.setViewportSize(VIEWPORT);
            await page.goto('./');
            await waitForAppReady(page);
        });

        test('is hidden by default', async ({ page }) => {
            await expect(page.locator(selector)).not.toBeVisible();
        });

        test(`opens from its own header button, with its heading and ${tabs.length === 0 ? 'no tabs' : 'its tabs'}`, async ({ page }) => {
            await page.click(button);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();
            await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(heading);
            await expect(dialog).toHaveAccessibleName(heading);
            await expect(dialog.getByRole('tab')).toHaveText([...tabs]);
        });

        test(`has the dialog shell styling, ${String(width)}px wide on a desktop and the screen's width on a phone`, async ({ page }) => {
            await page.click(button);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();

            const style = await dialog.evaluate(element => {
                const computed = getComputedStyle(element);
                return { position: computed.position, borderRadius: computed.borderRadius, width: element.getBoundingClientRect().width };
            });
            expect(style.position).toBe('fixed');
            expect(style.borderRadius).not.toBe('0px');
            expect(Math.abs(style.width - width)).toBeLessThanOrEqual(2);

            await page.setViewportSize(MOBILE_VIEWPORT);
            await expect.poll(() => dialog.evaluate(element => element.getBoundingClientRect().width)).toBeCloseTo(MOBILE_VIEWPORT.width - 20, 0);
        });

        test('closes when pressing Escape, and with its close button', async ({ page }) => {
            const dialog = page.locator(selector);
            await page.click(button);
            await expect(dialog).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(dialog).not.toBeVisible();

            await page.click(button);
            await dialog.getByRole('button', { name: 'Close' }).click();
            await expect(dialog).not.toBeVisible();
        });

        test('closes when clicking backdrop', async ({ page }) => {
            await page.click(button);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();

            // The dialog::backdrop covers the entire viewport, click at corner
            await page.mouse.click(10, 10);
            await expect(dialog).not.toBeVisible();
        });

        test('closes when clicking backdrop on mobile', async ({ page }) => {
            await page.setViewportSize(MOBILE_VIEWPORT);
            await page.click(button);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();

            await page.mouse.click(10, 10);
            await expect(dialog).not.toBeVisible();
        });
    });
}

test.describe('CSS Layout - Map Dialog', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
    });

    test('map dialog opens when clicking trade row', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();
    });

    test('map dialog opens when pressing Enter on a focused trade row', async ({ page }) => {
        await page.locator('.trade-row').first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#map-dialog')).toBeVisible();
    });

    test('arrow keys move focus between trade rows', async ({ page }) => {
        const rows = page.locator('.trade-row');
        await rows.first().focus();
        await page.keyboard.press('ArrowDown');
        await expect(rows.nth(1)).toBeFocused();
        await page.keyboard.press('ArrowUp');
        await expect(rows.first()).toBeFocused();
    });

    test('map dialog closes when pressing Escape', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();
        
        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
    });

    test('map dialog closes when clicking backdrop on mobile', async ({ page }) => {
        await page.setViewportSize(MOBILE_VIEWPORT);
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();
        
        // Click on the backdrop on mobile
        await page.mouse.click(10, 10);
        await expect(dialog).not.toBeVisible();
    });

    test('map dialog has circular styling', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        
        const container = page.locator('#map-container');
        await expect(container).toBeVisible();
        
        const borderRadius = await container.evaluate(element => getComputedStyle(element).borderRadius);
        expect(borderRadius).toBe('50%');
        
        const overflow = await container.evaluate(element => getComputedStyle(element).overflow);
        expect(overflow).toBe('hidden');
    });

    test('map dialog has square aspect ratio', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        
        const container = page.locator('#map-container');
        // The map's code may still be loading (a lazy chunk): wait for the dialog
        await expect(container).toBeVisible();
        const box = await container.boundingBox();
        expect(box).not.toBeNull();
        
        // Width and height should be equal (square for circular display)
        expect(box!.width).toBeCloseTo(box!.height, 1);
    });

    test('map dialog close button is positioned in top-right', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        
        const closeButton = page.locator('#close-map');
        await expect(closeButton).toBeVisible();
        
        const position = await closeButton.evaluate(element => getComputedStyle(element).position);
        expect(position).toBe('absolute');
        
        const buttonBox = await closeButton.boundingBox();
        const dialogBox = await page.locator('#map-dialog').boundingBox();
        expect(buttonBox).not.toBeNull();
        expect(dialogBox).not.toBeNull();
        
        // Close button should be near top-right of dialog
        expect(buttonBox!.x + buttonBox!.width).toBeCloseTo(dialogBox!.x + dialogBox!.width - 8, 10);
    });

    test('map dialog shows coordinates label', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        
        const coords = page.locator('#map-coords');
        await expect(coords).toBeVisible();
        
        const text = await coords.textContent();
        expect(text).toMatch(/[A-Z][a-z]+: -?\d+, -?\d+, -?\d+/);
    });

    test('map dialog closes via close button', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();
        
        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();
        
        await page.locator('#close-map').click();
        await expect(dialog).not.toBeVisible();
    });
});

test.describe('Map Dialog - Leaflet Integration', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
    });

    test('map dialog initializes Leaflet container', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        const mapContainer = page.locator('#map-container');
        await expect(mapContainer).toBeVisible();

        // Wait for Leaflet to add its container class
        await expect(page.locator('#map-container.leaflet-container')).toBeVisible({ timeout: 5000 });
    });

    test('shop pin marker is displayed on map', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        // Shop marker uses leaflet-pin-marker class
        const shopMarker = page.locator('.leaflet-pin-marker');
        await expect(shopMarker).toBeVisible({ timeout: 5000 });
    });
});

test.describe('Map Dialog - Player Markers Structure', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
    });

    test('Leaflet pane structure exists for markers', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        await expect(page.locator('#map-container.leaflet-container')).toBeVisible({ timeout: 5000 });

        // Leaflet map pane (parent of all panes) should exist
        const mapPane = page.locator('.leaflet-map-pane');
        await expect(mapPane).toBeAttached();
    });

    test('dialog supports absolute positioned edge markers', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();

        // Dialog position should support absolute positioned children
        const position = await dialog.evaluate(element => getComputedStyle(element).position);
        expect(position).toBe('fixed');
    });

    test('player name CSS class is defined', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        await expect(page.locator('#map-container.leaflet-container')).toBeVisible({ timeout: 5000 });

        // Verify the CSS class exists
        const hasPlayerNameStyle = await page.evaluate(() => {
            const rules = [...document.styleSheets]
                .flatMap(s => {
                    try { return [...s.cssRules]; }
                    catch { return []; }
                })
                .filter(r => r.cssText.includes('.player-name'));
            return rules.length > 0;
        });
        expect(hasPlayerNameStyle).toBe(true);
    });

    test('player edge marker CSS class is defined', async ({ page }) => {
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        await expect(page.locator('#map-container.leaflet-container')).toBeVisible({ timeout: 5000 });

        // Verify the CSS class exists
        const hasEdgeMarkerStyle = await page.evaluate(() => {
            const rules = [...document.styleSheets]
                .flatMap(s => {
                    try { return [...s.cssRules]; }
                    catch { return []; }
                })
                .filter(r => r.cssText.includes('.player-edge-marker'));
            return rules.length > 0;
        });
        expect(hasEdgeMarkerStyle).toBe(true);
    });
});

test.describe('Map Dialog - Backdrop Close Behavior', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
    });

    test('dragging on the backdrop pans the map and keeps the dialog open', async ({ page }) => {
        await page.locator('.trade-row').first().locator('.distance').click();
        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();
        await waitForShopMap(page);
        const lng = () => page.evaluate(() => (globalThis as unknown as LeafletWindow).__leafletMap.getCenter().lng);
        const before = await lng();

        await page.mouse.move(10, 10);
        await page.mouse.down();
        await page.mouse.move(110, 60, { steps: 10 });
        await page.mouse.up();

        await expect(dialog).toBeVisible();
        await expect.poll(lng).toBeLessThan(before);
    });

    test('pinching around the map zooms it', async ({ page }) => {
        await page.locator('.trade-row').first().locator('.distance').click();
        await expect(page.locator('#map-dialog')).toBeVisible();
        await waitForShopMap(page);
        const zoom = () => page.evaluate(() => (globalThis as unknown as LeafletWindow).__leafletMap.getZoom());
        const before = await zoom();

        // Two fingers on the backdrop left of the map, moving apart
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: readonly (readonly [number, number])[]) => cdp.send('Input.dispatchTouchEvent', {
            type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
        });
        await touch('touchStart', [[20, 300], [20, 340]]);
        for (let index = 1; index <= 10; index++) {
            await touch('touchMove', [[20, 300 - index * 10], [20, 340 + index * 10]]);
        }
        await touch('touchEnd', []);

        await expect(page.locator('#map-dialog')).toBeVisible();
        await expect.poll(zoom).toBeGreaterThan(before + 0.5);
    });
});
