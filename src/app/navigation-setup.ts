/**
 * Live navigation: the nav map, live updates, the nearby-shop tooltip and
 * the navigation controls, sharing one navigation state.
 *
 * @module app/navigation-setup
 */

import {
    computeRoute,
    getAllCartStops,
    syncNavProgressWithCart,
} from '../cart/index.js';
import { getTradeKey } from '../map/map-math.js';
import { createLiveNavigationHandler, createNavMapHandler, createNavState, createNavUpdatesHandler, createShopTooltipHandler } from '../navigation/index.js';
import { cartStore, getConfig, navigationStore, playerPositionService } from '../stores/index.js';
import type { App, Navigation } from './app.js';
import { switchTab } from './cart-tabs.js';
import { getElement } from './dom.js';

/**
 * Create the navigation handlers
 * @param app - The app's handlers
 * @returns Nav map, live updates and live navigation handlers
 */
export function createNavigation(app: App): Navigation {
    const navState = createNavState();

    const updateNearbyShopTooltip = createShopTooltipHandler({
        getRoute: () => navState.currentRoute.length > 0 ? navState.currentRoute : computeRoute(navigationStore.playerPosition, true),
        getActiveCartItemsAtLocation: (x: number, z: number) => cartStore.items.filter(item =>
            item.trade.x === x &&
            item.trade.z === z &&
            !navigationStore.progress.completedKeys.has(getTradeKey(item.trade))
        ),
        getTooltipElement: () => document.querySelector('#nav-shop-tooltip'),
        getPlayerPosition: () => navigationStore.playerPosition
    });

    const navMapHandler = createNavMapHandler(navState, {
        navigationStore,
        toggleStopCompletion: (stop, route) => app.cart.toggleStopCompletion(stop, route),
        onMapDrag: () => liveNav.switchToManualMode(),
    });

    const navUpdatesHandler = createNavUpdatesHandler(navState, {
        navigationStore,
        cartStore,
        navMapHandler,
        computeRoute,
        getAllCartStops,
        playerPositionService,
        renderCartDialog: () => app.cart.renderCartDialog(),
    });

    const liveNav = createLiveNavigationHandler(navState, {
        navigationStore,
        navMapHandler,
        navUpdatesHandler,
        computeRoute,
        getAllCartStops,
        syncNavProgressWithCart,
        getElement,
        playerPositionService,
        updateNearbyShopTooltip,
        switchTab: (tab) => { switchTab(app, tab); },
        createTimelineStop: (...arguments_) => app.cart.createTimelineStop(...arguments_),
        renderCartDialog: () => app.cart.renderCartDialog(),
        getConfig: () => getConfig(),
        cartStoreUniqueCount: () => cartStore.uniqueCount,
    });

    return { navMapHandler, navUpdatesHandler, liveNav };
}
