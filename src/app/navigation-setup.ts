/**
 * Live navigation, loaded on demand (ADR-021): its code is in the maps chunk
 * (app/maps-lazy.ts, handlers in app/navigation-handlers.ts), which loads
 * when navigation starts or the Route tab shows, if the prefetch after the
 * first data load has not loaded it yet.
 *
 * @module app/navigation-setup
 */

import { showToast } from '../rendering/toast.js';
import type { App, Navigation } from './app.js';
import { loadOnceKeeping } from './load-once.js';

const LOAD_FAILED_MESSAGE = "Couldn't load the navigation. Check your connection and try again.";

/**
 * Tell the user the navigation code could not be loaded
 * @param error - Why the load failed
 */
function reportLoadFailure(error: unknown): void {
    console.warn('Failed to load the navigation:', error);
    showToast({ message: LOAD_FAILED_MESSAGE, tone: 'alert' });
}

/**
 * Create live navigation; its handlers load on first use
 * @param app - The app's handlers
 * @returns Navigation entry points
 */
export function createNavigation(app: App): Navigation {
    const handlers = loadOnceKeeping(async () => {
        const { createNavigationHandlers } = await import('./maps-lazy.js');
        return createNavigationHandlers(app);
    });
    // Live updates and stopping only happen while navigating, which loaded the handlers
    const { loaded } = handlers;

    return {
        load: handlers.load,
        renderNavigateTab: () => { handlers.use(({ liveNav }) => { liveNav.renderNavigateTab(); }, reportLoadFailure); },
        recalculateRouteFromPlayer: () => { loaded()?.navUpdatesHandler.recalculateRouteFromPlayer(); },
        updatePlayerToNextLine: () => { loaded()?.navUpdatesHandler.updatePlayerToNextLine(); },
        updateLiveDistance: () => { loaded()?.navUpdatesHandler.updateLiveDistance(); },
        stopNavigation: () => { loaded()?.liveNav.stopNavigation(); },
        setupControls: () => {
            document.querySelector('#start-navigation')?.addEventListener('click', () => {
                handlers.use(({ liveNav }) => { liveNav.toggleNavigation(); }, reportLoadFailure);
            });
        },
    };
}
