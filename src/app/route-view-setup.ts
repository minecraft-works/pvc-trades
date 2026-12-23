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

/** What the navigation does as the Route view shows and hides its map */
export interface RouteMapPresenter {
    /** The map shows: it gets its view and follows the player again */
    readonly shown: () => void;
    /** The map is hidden: it stops moving and loading tiles */
    readonly hidden: () => void;
}

/**
 * Create the Route view
 * @param app - The app's handlers
 * @param presenter - The navigation map's side of showing and hiding it
 * @returns Its entry points for live navigation
 */
export function createRouteView(app: App, presenter: RouteMapPresenter): RouteView {
    const handler = {
        leavesOnEscape: true,
        show: (): void => {
            const element = navDialog();
            if (!element || element.open) { return; }
            // Shown in the page, the map leaves the focus where it was (the tab)
            const focused = document.activeElement;
            element.show();
            if (focused instanceof HTMLElement) { focused.focus({ preventScroll: true }); }
            presenter.shown();
        },
        hide: (): void => {
            navDialog()?.close();
            presenter.hidden();
        },
    };
    return {
        show: () => {
            app.views.enable('route', handler);
            app.views.show('route');
        },

        end: () => {
            app.views.disable('route');
            navDialog()?.close();
        },
    };
}
