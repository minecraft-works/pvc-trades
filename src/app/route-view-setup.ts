/**
 * The Route view (ADR-058): live navigation's map, in the page under the
 * search like the Map view, while navigating. Its tab shows from the start of
 * navigation to its end. Leaving the view (its ✕, Escape, Back or another
 * tab) keeps navigating: the position is still followed and stops still tick
 * off on arrival, and the tab brings the map back. End route (or the cart's
 * Stop) ends navigation: the tab goes, and the view before comes back.
 *
 * @module app/route-view-setup
 */

import type * as L from 'leaflet';

import { SELECTORS } from '../constants/selectors.js';
import type { RouteView } from '../navigation/live-navigation.js';
import type { App } from './app.js';

/**
 * The navigation map's element
 * @returns It, if the page has it
 */
function navDialog(): HTMLDialogElement | undefined {
    return document.querySelector<HTMLDialogElement>(SELECTORS.NAV_DIALOG) ?? undefined;
}

/**
 * Create the Route view
 * @param app - The app's handlers
 * @param getMap - The navigation map, once it is drawn
 * @returns Its entry points for live navigation
 */
export function createRouteView(app: App, getMap: () => L.Map | undefined): RouteView {
    const handler = {
        leavesOnEscape: true,
        show: (): void => {
            const element = navDialog();
            if (!element || element.open) { return; }
            // Shown in the page, the map leaves the focus where it was (the tab)
            const focused = document.activeElement;
            element.show();
            if (focused instanceof HTMLElement) { focused.focus({ preventScroll: true }); }
            // Hidden, the map kept its old size: measure it again
            getMap()?.invalidateSize();
        },
        hide: (): void => { navDialog()?.close(); },
    };
    return {
        show: () => {
            app.views.enable('route', handler);
            app.views.show('route');
        },
        leave: () => { app.views.back(); },
        end: () => {
            app.views.disable('route');
            navDialog()?.close();
        },
    };
}
