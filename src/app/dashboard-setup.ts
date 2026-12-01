/**
 * The daily deals dashboard with its snapshot store, loaded on demand (ADR-021)
 * through app/dialogs-setup.ts once the start of the visit has current data.
 *
 * @module app/dashboard-setup
 */

import { createDashboardUIHandler, type DashboardUIHandler } from '../dashboard/dashboard-ui.js';
import { updateClearButtonVisibility } from '../search/index.js';
import { favoritesStore } from '../stores/index.js';
import { snapshotStore } from '../stores/snapshot-store.js';
import type { App } from './app.js';

/**
 * Create the dashboard
 * @param app - The app's handlers
 * @returns The dashboard UI handler
 */
export function createDashboardUI(app: App): DashboardUIHandler {
    return createDashboardUIHandler({
        updateClearButtonVisibility,
        snapshotStore,
        favoritesStore,
        getAllTrades: () => app.dataLoader.getAllTrades(),
        search: () => app.search.search(),
        showNewTrades: () => { app.quickSearch.showNewTrades(); },
        getNewTradeKeys: () => app.dataLoader.newTrades.get(),
        setLocalNewTrades: (keys) => {
            // The rows and the "New" filter read the set: render them again only when it changed
            if (app.dataLoader.newTrades.setLocal(keys)) { app.search.search(); }
        },
    });
}
