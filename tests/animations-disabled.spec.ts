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

    // A 0.01 ms transition still showed the old value for a frame (ADR-003)
    for (const mode of ['test flag', 'reduced motion'] as const) {
        test(`starts no transition, so a change applies in the same frame (${mode})`, async ({ page }) => {
            await setupMockRoutes(page);
            if (mode === 'reduced motion') {
                await page.emulateMedia({ reducedMotion: 'reduce' });
            }
            await openApp(page);
            if (mode === 'reduced motion') {
                await page.evaluate(() => { delete document.documentElement.dataset['animationsDisabled']; });
            }

            const result = await page.evaluate(() => {
                const element = document.createElement('div');
                element.style.transition = 'opacity 1s, padding-top 1s';
                document.body.append(element);
                element.getBoundingClientRect();
                element.style.opacity = '0';
                element.style.paddingTop = '40px';
                const style = getComputedStyle(element);
                const applied = { opacity: style.opacity, paddingTop: style.paddingTop, running: element.getAnimations().length };
                element.remove();
                return applied;
            });

            expect(result).toEqual({ opacity: '0', paddingTop: '40px', running: 0 });
        });
    }
});
