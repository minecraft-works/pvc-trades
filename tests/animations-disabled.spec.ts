/**
 * The test fixtures' init script: it must set the animation flags before the
 * app starts, and patch Leaflet's `flyTo` once Leaflet loads. (A first version
 * threw on `document.documentElement` being null and did neither.)
 */

import { openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';
import { setupMockRoutes } from './helpers/layout-fixtures';

test.describe('Animations disabled in tests', () => {
    test('flags the document and the page before the app runs', async ({ page }) => {
        await setupMockRoutes(page);
        await openApp(page);

        await expect(page.locator('html')).toHaveAttribute('data-animations-disabled', 'true');
        expect(await page.evaluate(() => Reflect.get(globalThis, '__animationsDisabled'))).toBe(true);
    });

    test('replaces flyTo with an unanimated setView once Leaflet loads', async ({ page }) => {
        await setupMockRoutes(page);
        await openApp(page);

        await expect.poll(() => page.evaluate(() => {
            const leaflet: unknown = Reflect.get(globalThis, 'L');
            const map: unknown = typeof leaflet === 'object' && leaflet !== null ? Reflect.get(leaflet, 'Map') : undefined;
            const flyTo: unknown = typeof map === 'function' ? Reflect.get(map.prototype as object, 'flyTo') : undefined;
            return typeof flyTo === 'function' && flyTo.toString().includes('animate: false');
        })).toBe(true);
    });
});
