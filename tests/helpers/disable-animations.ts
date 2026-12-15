/**
 * Turns the app's animations off for a page, before any of its scripts run.
 * Shared by the Playwright specs and the BDD scenarios.
 * @module tests/helpers/disable-animations
 */

import type { Page } from '@playwright/test';

/**
 * Add the init script that sets the animation flags (JS and CSS) and makes
 * Leaflet's `flyTo` an unanimated `setView` once Leaflet loads.
 * @param page - Page to disable animations on
 */
export async function disableAnimations(page: Page): Promise<void> {
    await page.addInitScript(() => {
        // JS flag checked by shouldDisableAnimations() in src/rendering/animations.ts
        Reflect.set(globalThis, '__animationsDisabled', true);

        // CSS attribute checked by the [data-animations-disabled] rules in styles/test-mode.css.
        // At init time the document has no root element yet: wait for it.
        const flagDocument = (): void => {
            document.documentElement.dataset['animationsDisabled'] = 'true';
        };
        if (document.documentElement as HTMLElement | null) {
            flagDocument();
        } else {
            const observer = new MutationObserver(() => {
                if (document.documentElement as HTMLElement | null) {
                    observer.disconnect();
                    flagDocument();
                }
            });
            observer.observe(document, { childList: true });
        }

        // flyTo with duration 0 is unreliable; setView without animation is not
        const patchLeafletFlyTo = (): void => {
            const leaflet: unknown = Reflect.get(globalThis, 'L');
            const map: unknown = typeof leaflet === 'object' && leaflet !== null ? Reflect.get(leaflet, 'Map') : undefined;
            if (typeof map !== 'function') { return; }
            Reflect.set(map.prototype as object, 'flyTo', function flyTo(this: { setView: (...arguments_: unknown[]) => unknown }, latlng: unknown, zoom?: number) {
                return this.setView(latlng, zoom, { animate: false });
            });
        };
        const existingLeaflet: unknown = Reflect.get(globalThis, 'L');
        if (existingLeaflet) {
            patchLeafletFlyTo();
        } else {
            // Leaflet assigns window.L when it loads
            Object.defineProperty(globalThis, 'L', {
                configurable: true,
                set(value: unknown) {
                    Object.defineProperty(globalThis, 'L', { value, writable: true, configurable: true });
                    patchLeafletFlyTo();
                },
            });
        }
    });
}
