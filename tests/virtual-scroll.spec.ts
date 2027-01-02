/**
 * Virtual Scrolling Tests using Playwright
 * 
 * These tests verify that the virtual scroller is working correctly:
 * - Only visible rows are rendered in the DOM
 * - Scrolling renders new rows dynamically
 * - Search updates the virtual scroller correctly
 * - Layout and alignment remain correct with virtual scrolling
 * 
 * Run with: npx playwright test virtual-scroll.spec.ts
 */

import type { Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const VIEWPORT = { width: 1280, height: 720 };

// Generate a large mock dataset to test virtualization
function generateLargeMockData(count: number) {
    const shops = [];
    for (let index = 0; index < count; index++) {
        // Determine world type based on index
        let worldType = 'world';
        if (index % 3 === 0) {
            worldType = 'world_nether';
        } else if (index % 3 === 1) {
            worldType = 'world_the_end';
        }

        shops.push({
            location: `${index * 10}.0, 69.0, ${index * 5}.0`,
            world: worldType,
            recipes: [
                {
                    resultItem: { type: 'DIAMOND', name: 'Diamond', amount: (index % 10) + 1 },
                    item1: { type: 'EMERALD', name: 'Emerald', amount: ((index % 20) + 1) * 2 },
                    stock: (index % 100) + 1
                }
            ]
        });
    }
    return { data: shops };
}

// 500 trades should be enough to test virtualization
const LARGE_MOCK_DATA = generateLargeMockData(500);

/**
 * Whether the rendered rows cover the viewport (or reach the start/end of the list)
 * @param page - Page
 * @returns True when no part of the viewport lacks its rows
 */
function rowsCoverViewport(page: Page): Promise<boolean> {
    return page.evaluate(() => {
        const results = document.querySelector<HTMLElement>('#results');
        const rows = [...document.querySelectorAll('.trade-row')];
        const first = rows.at(0)?.getBoundingClientRect();
        const last = rows.at(-1)?.getBoundingClientRect();
        if (!results || !first || !last) { return false; }
        const { paddingTop, paddingBottom } = getComputedStyle(results);
        const coversTop = first.top <= 0 || Number.parseFloat(paddingTop) === 0;
        const coversBottom = last.bottom >= innerHeight || Number.parseFloat(paddingBottom) === 0;
        return coversTop && coversBottom;
    });
}

/**
 * Scroll the window, then wait until the virtual list has rendered the rows for
 * the new position: it updates in the animation frame after the scroll event.
 * @param page - Page
 * @param scroll - Scroll by a distance or to a position, in px
 * @param scroll.by - Distance to scroll down
 * @param scroll.to - Position to scroll to
 */
async function scrollWindow(page: Page, scroll: { by: number } | { to: number }): Promise<void> {
    await page.evaluate(async (target) => {
        if ('to' in target) { window.scrollTo(0, target.to); } else { window.scrollBy(0, target.by); }
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, scroll);
    await expect.poll(() => rowsCoverViewport(page), 'Rows should cover the viewport at the new scroll position').toBe(true);
}

/**
 * Type a Buying search and wait until the results show it (matches are highlighted).
 * @param page - Page
 * @param text - Search text
 */
async function searchWant(page: Page, text: string): Promise<void> {
    await page.fill('#searchWant', text);
    const highlights = page.locator('.trade-row mark');
    await (text ? expect(highlights.first()).toBeVisible() : expect(highlights).toHaveCount(0));
}

test.describe('Virtual Scrolling - DOM Efficiency', () => {
    test.beforeEach(async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
    });

    test('renders fewer rows than total data count (virtualization active)', async ({ page }) => {
        const rows = page.locator('.trade-row');
        const renderedCount = await rows.count();
        
        // With 500 items and a 720px viewport, should render far fewer rows
        // Typically around 20-50 visible rows depending on row height
        expect(renderedCount, 'Should render fewer rows than total data').toBeLessThan(500);
        expect(renderedCount, 'Should render at least some rows').toBeGreaterThan(5);
    });

    test('results container has padding for virtual scroll space', async ({ page }) => {
        const results = page.locator('#results');
        
        // Virtual scroller adds padding-top and padding-bottom to simulate scroll space
        const paddingBottom = await results.evaluate(element => {
            const style = getComputedStyle(element);
            return Number.parseInt(style.paddingBottom, 10);
        });
        
        // With 500 items, there should be significant padding for off-screen items
        expect(paddingBottom, 'Should have padding-bottom for virtual scroll space').toBeGreaterThan(0);
    });

    test('scrolling down renders new rows', async ({ page }) => {
        // Get initial first row's data
        const getFirstRowData = async () => {
            const firstRow = page.locator('.trade-row').first();
            return {
                x: await firstRow.getAttribute('data-x'),
                y: await firstRow.getAttribute('data-y'),
                z: await firstRow.getAttribute('data-z')
            };
        };

        const initialData = await getFirstRowData();

        // Scroll down significantly
        await scrollWindow(page, { by: 2000 });

        // First visible row should now be different
        const afterScrollData = await getFirstRowData();
        
        // At least one coordinate should be different (we scrolled to different rows)
        const isDifferent = 
            initialData.x !== afterScrollData.x ||
            initialData.y !== afterScrollData.y ||
            initialData.z !== afterScrollData.z;
        
        expect(isDifferent, 'First visible row should change after scrolling').toBe(true);
    });

    test('scrolling back up restores previous rows', async ({ page }) => {
        // Get initial first row's data
        const getFirstRowData = async () => {
            const firstRow = page.locator('.trade-row').first();
            return await firstRow.getAttribute('data-x');
        };

        const initialX = await getFirstRowData();

        // Scroll down
        await scrollWindow(page, { by: 2000 });

        // Scroll back up
        await scrollWindow(page, { to: 0 });

        // First row should be back to original
        const afterScrollBackX = await getFirstRowData();
        expect(afterScrollBackX, 'First row should be restored after scrolling back').toBe(initialX);
    });

    test('row count stays reasonable during scroll', async ({ page }) => {
        const getRowCount = () => page.locator('.trade-row').count();

        const initialCount = await getRowCount();

        // Scroll to middle
        await scrollWindow(page, { by: 5000 });
        const middleCount = await getRowCount();

        // Scroll to near bottom
        await scrollWindow(page, { by: 10_000 });
        const bottomCount = await getRowCount();

        // Row count should stay within a reasonable range (not grow unbounded)
        const maxExpected = 100; // Virtual scroller should never render more than ~100 rows
        
        expect(initialCount, 'Initial row count should be reasonable').toBeLessThan(maxExpected);
        expect(middleCount, 'Middle scroll row count should be reasonable').toBeLessThan(maxExpected);
        expect(bottomCount, 'Bottom scroll row count should be reasonable').toBeLessThan(maxExpected);
    });
});

test.describe('Virtual Scrolling - Search Integration', () => {
    test.beforeEach(async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
    });

    test('search filters virtual scroller results', async ({ page }) => {
        // Search for specific term that won't match all
        await searchWant(page, 'diamond');

        const filteredCount = await page.locator('.trade-row').count();
        
        // All our mock data has Diamond, so count should be similar
        // but let's verify search works
        expect(filteredCount).toBeGreaterThan(0);
    });

    test('clearing search restores virtual scroller', async ({ page }) => {
        // Search for something
        await searchWant(page, 'diamond');

        // Clear search
        await searchWant(page, '');

        // Should still have results and virtual scrolling should work
        const count = await page.locator('.trade-row').count();
        expect(count).toBeGreaterThan(0);
        expect(count).toBeLessThan(500); // Still virtualized
    });

    test('empty results leave no scroll space and the layout does not shift', async ({ page }) => {
        // Wide enough that the content is centered, so a disappearing scrollbar would move it
        await page.setViewportSize({ width: 1600, height: 900 });
        const searchLeft = () => page.locator('.search-container').evaluate(element => element.getBoundingClientRect().left);
        const leftWithResults = await searchLeft();

        await page.fill('#searchWant', 'xyznonexistent123');
        await expect(page.locator('.no-results')).toBeVisible();

        // The scroller's inline padding must not linger as a page-high empty area
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(false);
        expect(await searchLeft()).toBe(leftWithResults);
    });

    test('search after scroll works correctly', async ({ page }) => {
        // Scroll down first
        await scrollWindow(page, { by: 2000 });

        // Now search - virtual scroller should update with filtered results
        await searchWant(page, 'diamond');

        // Rows should be visible (all our mock data has Diamond)
        const rowCount = await page.locator('.trade-row').count();
        expect(rowCount).toBeGreaterThan(0);
    });
});

test.describe('Virtual Scrolling - Layout Integrity', () => {
    test.beforeEach(async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
    });

    test('header columns align with virtual scrolled rows', async ({ page }) => {
        // Scroll down to ensure we're viewing virtualized rows
        await scrollWindow(page, { by: 1000 });

        // Header has 9 cols, row has 9
        // Only visible columns should align
        const headerCols = page.locator('#table-header .col:not(.mobile-only)');
        const firstRowCols = page.locator('.trade-row').first().locator('.col, .add-to-cart-btn');

        const headerCount = await headerCols.count();
        const rowColCount = await firstRowCols.count();

        // Header and row should both have 9 columns
        expect(headerCount, 'Header should have 9 visible columns on desktop').toBe(9);
        expect(rowColCount, 'Row should have 9 columns').toBe(9);

        // Check alignment of visible columns
        for (let index = 0; index < headerCount; index++) {
            const headerCol = headerCols.nth(index);
            const rowCol = firstRowCols.nth(index);

            const headerDisplay = await headerCol.evaluate(element => getComputedStyle(element).display);
            if (headerDisplay === 'none') { continue; }

            const headerBox = await headerCol.boundingBox();
            const rowBox = await rowCol.boundingBox();

            if (headerBox && rowBox) {
                // Left edges should align (allow 2px tolerance)
                expect(
                    Math.abs(headerBox.x - rowBox.x),
                    `Column ${index} should align after scroll`
                ).toBeLessThanOrEqual(2);
            }
        }
    });

    test('row grid template matches header grid template', async ({ page }) => {
        await scrollWindow(page, { by: 500 });

        const header = page.locator('#table-header');
        const firstRow = page.locator('.trade-row').first();

        const headerGrid = await header.evaluate(element => getComputedStyle(element).gridTemplateColumns);
        const rowGrid = await firstRow.evaluate(element => getComputedStyle(element).gridTemplateColumns);

        // Both should have the same column definition
        expect(headerGrid).toBe(rowGrid);
    });

    test('trade rows maintain consistent height during scroll', async ({ page }) => {
        const measureRowHeights = async () => {
            const rows = page.locator('.trade-row');
            const count = await rows.count();
            const heights: number[] = [];
            
            for (let index = 0; index < Math.min(count, 5); index++) {
                const box = await rows.nth(index).boundingBox();
                if (box) {heights.push(box.height);}
            }
            return heights;
        };

        const initialHeights = await measureRowHeights();

        // Scroll down
        await scrollWindow(page, { by: 2000 });

        const scrolledHeights = await measureRowHeights();

        // Heights should be consistent
        const allHeights = [...initialHeights, ...scrolledHeights];
        const minHeight = Math.min(...allHeights);
        const maxHeight = Math.max(...allHeights);

        expect(
            maxHeight - minHeight,
            'Row heights should be consistent across scroll positions'
        ).toBeLessThanOrEqual(2);
    });

    test('click handlers work on virtual scrolled rows', async ({ page }) => {
        // Scroll down to get different rows
        await scrollWindow(page, { by: 1500 });

        // Click on a trade row distance cell to open map
        const row = page.locator('.trade-row').first();
        await row.locator('.distance').click();

        // Map dialog should open
        const mapDialog = page.locator('#map-dialog');
        await expect(mapDialog).toBeVisible();

        // Close dialog
        await page.keyboard.press('Escape');
    });
});

test.describe('Virtual Scrolling - Performance', () => {
    test('initial render completes quickly with large dataset', async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);

        const startTime = Date.now();
        await openApp(page);
        const endTime = Date.now();

        const loadTime = endTime - startTime;
        
        // Should load within 5 seconds even with 500 items
        expect(loadTime, 'Initial render should be fast').toBeLessThan(5000);
    });

    test('scroll events are handled efficiently', async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);

        // Perform rapid scrolling
        const startTime = Date.now();
        
        for (let index = 0; index < 10; index++) {
            await scrollWindow(page, { by: 500 });
        }
        
        const endTime = Date.now();
        const scrollTime = endTime - startTime;

        // Rapid scrolling should not cause significant lag
        // 10 scrolls, each waiting for the list to render its rows, within 2 s
        expect(scrollTime, 'Scrolling should be smooth').toBeLessThan(2000);

        // Should still have reasonable row count after rapid scroll
        const rowCount = await page.locator('.trade-row').count();
        expect(rowCount).toBeLessThan(100);
    });

    test('a refresh with trades added above keeps the middle trade by building only the rows in view, and scrolling on reuses rows', async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
        await scrollWindow(page, { by: 3000 });
        const middleKey = (): Promise<string | undefined> => page.evaluate(() => document.elementFromPoint(globalThis.innerWidth / 2, globalThis.innerHeight / 2)?.closest<HTMLElement>('.trade-row')?.dataset['tradeKey']);
        const kept = await middleKey();
        const shown = await page.locator('.trade-row').count();
        // Count every trade row the list builds from here on
        await page.evaluate(() => {
            const created = { rows: 0 };
            Object.assign(globalThis, { __createdRows: created });
            new MutationObserver(records => {
                for (const record of records) { created.rows += [...record.addedNodes].filter(node => node instanceof HTMLElement && node.classList.contains('trade-row')).length; }
            }).observe(document.querySelector('#results') ?? document.body, { childList: true });
        });
        const createdRows = (): Promise<number> => page.evaluate(() => (globalThis as unknown as { __createdRows: { rows: number } }).__createdRows.rows);

        // Two Diamond trades far cheaper than any: first in the Deal sort, the others' order unchanged
        const cheap = { location: '1.0, 69.0, 1.0', world: 'world', recipes: [{ resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 64 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 1 }, stock: 50 }] };
        await mockShopData(page, { data: [cheap, { ...cheap, location: '2.0, 69.0, 2.0' }, ...LARGE_MOCK_DATA.data] });
        await page.evaluate(() => globalThis.refreshShopData());
        await expect(page.locator('#table-container')).toHaveAttribute('aria-rowcount', String(LARGE_MOCK_DATA.data.length + 3));
        expect(await middleKey(), 'The trade in the middle of the window stays there').toBe(kept);
        // One build of the rows in view, plus the two the scroll with them brought in: never the whole list
        expect(await createdRows(), 'A refresh builds only the rows in view').toBeLessThanOrEqual(shown + 2);

        const afterRefresh = await createdRows();
        await scrollWindow(page, { by: 320 });
        // 320 px is about ten rows: the rows still in view are kept, not built again
        expect(await createdRows() - afterRefresh, 'Scrolling builds only the rows coming into view').toBeLessThanOrEqual(12);
    });
});

test.describe('Virtual Scrolling - CSS Properties', () => {
    test.beforeEach(async ({ page }) => {
        await mockShopData(page, LARGE_MOCK_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
    });

    test('#results container is block display for virtual scroller', async ({ page }) => {
        const results = page.locator('#results');
        const display = await results.evaluate(element => getComputedStyle(element).display);
        expect(display).toBe('block');
    });

    test('#table-container is simple block without grid', async ({ page }) => {
        const container = page.locator('#table-container');
        const display = await container.evaluate(element => getComputedStyle(element).display);
        // Should be block, not grid (grid moved to header and rows individually)
        expect(display).toBe('block');
    });

    test('#table-header has its own grid layout', async ({ page }) => {
        const header = page.locator('#table-header');
        const display = await header.evaluate(element => getComputedStyle(element).display);
        expect(display).toBe('grid');
    });

    test('trade rows have grid layout', async ({ page }) => {
        const row = page.locator('.trade-row').first();
        const display = await row.evaluate(element => getComputedStyle(element).display);
        expect(display).toBe('grid');
    });

    test('body does not have overflow hidden (allows window scroll)', async ({ page }) => {
        const overflow = await page.evaluate(() => getComputedStyle(document.body).overflow);
        // Should allow scrolling (visible or auto, not hidden)
        expect(overflow).not.toBe('hidden');
    });
});
