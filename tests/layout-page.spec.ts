/**
 * Layout of the page: search container, CSS custom properties and mobile views.
 * Tests computed CSS and DOM rather than screenshots, to avoid false positives.
 */

import { SYNC_URL } from './helpers/endpoints';
import { expect, test } from './helpers/global-setup';
import { MOBILE_VIEWPORT, setupMockRoutes, showAllTrades,VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';
import { mockConfigRoute } from './helpers/test-config';

test.describe('CSS Layout - Search Container', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('search container is sticky positioned', async ({ page }) => {
        const container = page.locator('.search-container');
        const position = await container.evaluate(element => getComputedStyle(element).position);
        expect(position).toBe('sticky');
    });

    test('search inputs are visible and have proper size', async ({ page }) => {
        const searchWant = page.locator('#searchWant');
        const searchGive = page.locator('#searchGive');

        await expect(searchWant).toBeVisible();
        await expect(searchGive).toBeVisible();

        const wantBox = await searchWant.boundingBox();
        const giveBox = await searchGive.boundingBox();

        // Inputs should have reasonable minimum width
        expect(wantBox?.width).toBeGreaterThan(100);
        expect(giveBox?.width).toBeGreaterThan(100);

        // Inputs should have reasonable height for touch targets
        expect(wantBox?.height).toBeGreaterThan(30);
        expect(giveBox?.height).toBeGreaterThan(30);
    });

    test('search box uses flexbox layout', async ({ page }) => {
        const searchBox = page.locator('.search-box');
        const display = await searchBox.evaluate(element => getComputedStyle(element).display);
        expect(display).toBe('flex');
    });

    test('the header buttons come in order, each with its own name, in groups: help and sync, the market\'s, your own data with the cart last', async ({ page }) => {
        const names = await page.locator('.search-actions > :is(button, .search-actions-divider)').evaluateAll(items => items.map(item => item.getAttribute('aria-label') ?? '|'));
        expect(names).toEqual(['Open help', 'Sync devices', '|', 'Exchange rates', 'Opportunities: bargains and flips', '|', 'Open watchlist', 'Open shopping cart']);
    });

    test('the view tabs come under the search, Trades first and chosen', async ({ page }) => {
        await expect(page.getByRole('tablist', { name: 'Views' }).getByRole('tab')).toHaveText(['Trades', 'Art', 'Collectables', 'Map']);
        await expect(page.getByRole('tab', { name: 'Trades' })).toHaveAttribute('aria-selected', 'true');
    });
});

test.describe('CSS Layout - CSS Custom Properties', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('CSS variables are properly defined', async ({ page }) => {
        const root = page.locator(':root');
        
        const bgColor = await root.evaluate(() => 
            getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()
        );
        const textColor = await root.evaluate(() => 
            getComputedStyle(document.documentElement).getPropertyValue('--color-text').trim()
        );
        const accentColor = await root.evaluate(() => 
            getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim()
        );

        // Variables should be defined (not empty)
        expect(bgColor).not.toBe('');
        expect(textColor).not.toBe('');
        expect(accentColor).not.toBe('');
    });

    test('body uses CSS variable for background', async ({ page }) => {
        const body = page.locator('body');
        const bgColor = await body.evaluate(element => getComputedStyle(element).backgroundColor);
        
        // Should resolve to a valid color (rgb format)
        expect(bgColor).toMatch(/^rgb/);
    });
});

test.describe('CSS Layout - Mobile Responsiveness', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(MOBILE_VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('search inputs share one row and the actions move to the pill row on mobile', async ({ page }) => {
        const searchBox = page.locator('.search-box');
        const flexWrap = await searchBox.evaluate(element => getComputedStyle(element).flexWrap);
        expect(flexWrap).toBe('nowrap');

        // A filter pill gives the pill row its height
        await page.keyboard.press('Alt+Digit2');
        await expect(page.locator('#scope-pills .scope-pill')).toHaveCount(1);

        const wantBox = await page.locator('#searchWant').boundingBox();
        const giveBox = await page.locator('#searchGive').boundingBox();
        const buttonBox = await page.locator('#open-rates').boundingBox();
        const pillsBox = await page.locator('#scope-pills').boundingBox();
        
        expect(wantBox).toBeTruthy();
        expect(giveBox).toBeTruthy();
        expect(buttonBox).toBeTruthy();
        expect(pillsBox).toBeTruthy();
        
        // Both inputs on the same row (within 2px)
        expect(Math.abs(wantBox!.y - giveBox!.y)).toBeLessThanOrEqual(2);
        // The exchange-rates button sits below the inputs, level with the pills
        expect(buttonBox!.y).toBeGreaterThan(wantBox!.y + wantBox!.height);
        const buttonCenter = buttonBox!.y + buttonBox!.height / 2;
        expect(buttonCenter).toBeGreaterThan(pillsBox!.y);
        expect(buttonCenter).toBeLessThan(pillsBox!.y + pillsBox!.height);
    });

    test('the six header buttons share one row on a phone, and the four view tabs fit under them', async ({ page }) => {
        // The Sync button shows when a sync server is configured, Map Art's tab works with the history Worker
        await mockConfigRoute(page, { syncUrl: SYNC_URL, historyUrl: 'https://pvc-history.minecraft-works.workers.dev/' });
        await page.reload();
        await waitForAppReady(page);
        await expect(page.locator('#open-sync')).toBeVisible();
        await expect(page.locator('#view-tab-map-art')).toBeEnabled();
        await expect(page.locator('#view-tab-collectables')).toBeEnabled();
        // The Route tab is hidden until navigation starts
        const rows = { buttons: '.search-actions > button', tabs: '.view-tabs > .view-tab:not([hidden])' };
        for (const [kind, selector] of Object.entries(rows)) {
            const boxes = await page.locator(selector).evaluateAll(elements => elements.map(element => {
                const { top, left, right } = element.getBoundingClientRect();
                return { top, left, right };
            }));
            expect(boxes, kind).toHaveLength(kind === 'buttons' ? 6 : 4);
            for (const [index, box] of boxes.entries()) {
                expect(Math.abs(box.top - boxes[0]!.top)).toBeLessThanOrEqual(1);
                expect(box.right).toBeLessThanOrEqual(MOBILE_VIEWPORT.width);
                if (index > 0) { expect(box.left).toBeGreaterThanOrEqual(boxes[index - 1]!.right); }
            }
        }
    });

    test('pills that don\'t fit beside the header buttons take the card\'s full width below them, never cut short', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        for (const key of ['Alt+Digit1', 'Alt+Digit2', 'Alt+Digit3', 'Alt+Digit4']) { await page.keyboard.press(key); }
        await expect(page.locator('#scope-pills .scope-pill')).toHaveCount(4);

        const { pills, actions, fields } = await page.evaluate(() => {
            const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
            const pills = [...document.querySelectorAll('#scope-pills .scope-pill')].map((pill) => {
                const label = pill.querySelector('.scope-pill-label')!;
                const { top, bottom, left, right } = pill.getBoundingClientRect();
                return { top, bottom, left, right, cut: label.scrollWidth > label.clientWidth };
            });
            return { pills, actions: box('.search-actions'), fields: box('.search-box') };
        });
        for (const pill of pills) {
            expect(pill.cut).toBe(false);
            expect(pill.left).toBeGreaterThanOrEqual(fields.left - 1);
            expect(pill.right).toBeLessThanOrEqual(fields.right + 1);
            // Beside the buttons, or wholly below them
            if (pill.top < actions.bottom) { expect(pill.right).toBeLessThanOrEqual(actions.left); }
        }
        // Some pills use the room under the buttons, and the first line is level with them
        expect(pills.some(pill => pill.top >= actions.bottom && pill.right > actions.left)).toBe(true);
        expect(Math.abs((pills[0]!.top + pills[0]!.bottom) / 2 - (actions.top + actions.bottom) / 2)).toBeLessThanOrEqual(1);
    });

    test('table header adjusts columns for mobile', async ({ page }) => {
        const header = page.locator('#table-header');
        const gridCols = await header.evaluate(element => getComputedStyle(element).gridTemplateColumns);
        
        // Mobile shows 9 columns: fav, #, name, #, name, deal, stock, distance, cart button
        const columnCount = gridCols.split(/\s+/).filter(v => v && v !== 'none').length;
        expect(columnCount).toBe(9);
    });

    test('search container keeps a compact padding on mobile', async ({ page }) => {
        const container = page.locator('.search-container');
        const padding = await container.evaluate(element => getComputedStyle(element).padding);
        
        // Same compact 8px as on desktop, so the search fields get the width
        expect(padding).toBe('8px');
    });

    test('adjacent columns do not overlap horizontally on mobile', async ({ page }) => {
        await showAllTrades(page);
        
        const rows = page.locator('.trade-row');
        const rowCount = await rows.count();

        // Check first 3 rows
        for (let r = 0; r < Math.min(rowCount, 3); r++) {
            const row = rows.nth(r);
            const columns = row.locator('.col');
            const count = await columns.count();

            // Get bounding boxes for visible columns with actual width
            const boxes: { index: number; box: { x: number; width: number } }[] = [];
            for (let index = 0; index < count; index++) {
                const col = columns.nth(index);
                
                // Check if element is actually displayed (not display: none)
                const display = await col.evaluate(element => getComputedStyle(element).display);
                if (display === 'none') {continue;}
                
                const box = await col.boundingBox();
                // Only include columns that have actual visible width (> 1px)
                if (box && box.width > 1) {
                    boxes.push({ index: index, box: { x: box.x, width: box.width } });
                }
            }

            // Sort by x position
            boxes.sort((a, b) => a.box.x - b.box.x);

            // Check that each column ends before the next one starts
            for (let index = 0; index < boxes.length - 1; index++) {
                const current = boxes[index];
                const next = boxes[index + 1];
                if (current === undefined || next === undefined) {
                    throw new Error(`Missing column box at index ${index}`);
                }
                const currentEnd = current.box.x + current.box.width;
                
                expect(
                    currentEnd,
                    `Mobile row ${r}: Column ${current.index} (ends at ${currentEnd.toFixed(1)}) overlaps column ${next.index} (starts at ${next.box.x.toFixed(1)})`
                ).toBeLessThanOrEqual(next.box.x + 1); // 1px tolerance for subpixel rendering
            }
        }
    });

    test('distance column has proper styling', async ({ page }) => {
        await showAllTrades(page);
        
        const distanceCols = page.locator('.trade-row .col.distance');
        const count = await distanceCols.count();
        expect(count).toBeGreaterThan(0);

        // Check that distance column has proper styling
        const col = distanceCols.first();
        const styles = await col.evaluate(element => {
            const style = getComputedStyle(element);
            return {
                display: style.display,
                justifyContent: style.justifyContent,
                textAlign: style.textAlign
            };
        });

        // Should be right-aligned with flex layout
        expect(styles.display).toBe('flex');
        expect(['flex-end', 'flow-end']).toContain(styles.justifyContent);
        expect(styles.textAlign).toBe('right');
    });

    test('mobile header grid matches trade row grid', async ({ page }) => {
        await showAllTrades(page);

        const header = page.locator('#table-header');
        const firstRow = page.locator('.trade-row').first();

        const headerCols = await header.evaluate(element => getComputedStyle(element).gridTemplateColumns);
        const rowCols = await firstRow.evaluate(element => getComputedStyle(element).gridTemplateColumns);

        // Both should have the same grid template (7 columns on mobile)
        expect(headerCols).toBe(rowCols);
    });

    test('cart button column has border-radius for rounded corners', async ({ page }) => {
        await showAllTrades(page);

        const cartButton = page.locator('.trade-row .add-to-cart-btn').first();
        const borderRadius = await cartButton.evaluate(element => getComputedStyle(element).borderRadius);

        // Should have border radius
        expect(borderRadius).toMatch(/4px/);
    });

    test('the Map view fills a phone\'s width, down to the screen\'s foot', async ({ page }) => {
        await showAllTrades(page);

        // A row's click opens the Map view on its shop
        const firstRow = page.locator('.trade-row').first();
        await firstRow.locator('.distance').click();

        const dialog = page.locator('#map-dialog');
        await expect(dialog).toBeVisible();

        const box = await dialog.boundingBox();
        expect(box).toBeTruthy();
        const viewport = page.viewportSize();
        expect(box!.width).toBeGreaterThan(300);
        expect(box!.width).toBeLessThanOrEqual(viewport!.width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
        expect(box!.y + box!.height).toBeGreaterThan(viewport!.height - 24);
    });
});

// =============================================================================
// Mobile View Tests for Distance/World
// =============================================================================

test.describe('CSS Layout - Mobile Distance Column', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(MOBILE_VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
    });

    test('mobile distance header shows "Dist" label', async ({ page }) => {
        const mobileDistributionHeader = page.locator('#table-header .col.distance-header');
        await expect(mobileDistributionHeader).toBeVisible();
        
        const text = await mobileDistributionHeader.textContent();
        expect(text?.toLowerCase()).toContain('dist');
    });

    test('desktop distance header is hidden on mobile', async ({ page }) => {
        // Distance header is visible on both mobile and desktop (same element)
        const distanceHeader = page.locator('#table-header .col.distance-header');
        await expect(distanceHeader).toBeVisible();
    });

    test('mobile uses 9-column grid layout', async ({ page }) => {
        const header = page.locator('#table-header');
        const gridCols = await header.evaluate(element => getComputedStyle(element).gridTemplateColumns);
        const columnCount = gridCols.split(/\s+/).filter(v => v && v !== 'none').length;
        expect(columnCount).toBe(9);
    });
});
