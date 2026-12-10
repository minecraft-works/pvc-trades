/**
 * Live navigation's handlers: the nav map, live updates, the nearby-shop
 * tooltip and the navigation controls, sharing one navigation state. Loaded
 * on demand through app/maps-lazy.ts (see app/navigation-setup.ts).
 *
 * @module app/navigation-handlers
 */

import { computeRoute, getAllCartStops, getRemainingStops, syncNavProgressWithCart } from '../cart/cart-route.js';
import { withRouteOrder } from '../cart/route-order.js';
import { createRouteTimeline } from '../cart/route-timeline.js';
import { DIALOG_IDS } from '../constants.js';
import type { LiveNavigationHandler, NavMapHandler, NavUpdatesHandler } from '../navigation/index.js';
import { createLiveNavigationHandler, createNavMapHandler, createNavState, createNavUpdatesHandler, createShopTooltipHandler } from '../navigation/index.js';
import { cartStore, getConfig, navigationStore } from '../stores/index.js';
import { playerPositionService } from '../stores/player-position-service.js';
import { getTradeKey } from '../trade-key.js';
import type { RouteStop } from '../types.js';
import type { App } from './app.js';
import { switchTab } from './cart-tabs.js';
import { getElement } from './dom.js';

/** The live navigation handlers */
export interface NavigationHandlers {
    readonly navMapHandler: NavMapHandler;
    readonly navUpdatesHandler: NavUpdatesHandler;
    readonly liveNav: LiveNavigationHandler;
}

/**
/**
 * How many stops at the start of the route keep a set order (a flip or trade chain)
 * @returns Items with a place in the route order and a quantity
 */
function countOrderedStops(): number {
    return cartStore.items.filter(item => item.quantity > 0 && item.step !== undefined).length;
}

/**
 * Mark a route stop collected, or not, and redraw what shows it: the cart, the
 * Route tab and, while navigating, the route from the player
 * @param app - The app's handlers
 * @param stop - The stop
 * @param route - The route it is on
 */
function toggleStopCompletion(app: App, stop: RouteStop, route: RouteStop[]): void {
    if (stop.type !== 'shop' || !stop.cartItem) { return; }

    const key = getTradeKey(stop.cartItem.trade);
    if (navigationStore.progress.completedKeys.has(key)) {
        navigationStore.unmarkStopComplete(key);
    } else {
        navigationStore.markStopComplete(key);
    }
    syncNavProgressWithCart(route);

    app.cart.renderCartDialog();
    app.navigation.renderNavigateTab();
    if (navigationStore.isActive) {
        app.navigation.recalculateRouteFromPlayer();
        app.navigation.updatePlayerToNextLine();
        app.navigation.updateLiveDistance();
    }
}

/**
 * Create the navigation handlers and wire the navigation dialog's controls
 * @param app - The app's handlers
 * @returns Nav map, live updates and live navigation handlers
 */
export function createNavigationHandlers(app: App): NavigationHandlers {
    const navState = createNavState();

    // The stops of the Route tab and the nav panel: only navigation draws them
    const createStop = createRouteTimeline({
        toggleStopCompletion: (stop, route) => { toggleStopCompletion(app, stop, route); },
        showOnMap: (stop, y) => {
            app.mapOpenedFromCart = true;
            getElement<HTMLDialogElement>(DIALOG_IDS.CART).close();
            app.shopMapDialog.openShop(stop.x, y, stop.z, stop.world);
        },
    });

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
        toggleStopCompletion: (stop, route) => { toggleStopCompletion(app, stop, route); },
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
        getRemainingStops,
        countOrderedStops,
        getElement,
        playerPositionService,
        updateNearbyShopTooltip,
        clearRouteOrder: () => {
            cartStore.replaceAll(withRouteOrder(cartStore.items, []));
            liveNav.renderNavigateTab();
        },
        switchTab: (tab) => { switchTab(app, tab); },
        createTimelineStop: (stop, stopIndex, route, _previousStop, forNavPanel) => createStop(stop, stopIndex, route, forNavPanel),
        renderCartDialog: () => app.cart.renderCartDialog(),
        getConfig: () => getConfig(),
        cartStoreUniqueCount: () => cartStore.uniqueCount,
    });
    liveNav.setupNavigationControls();

    return { navMapHandler, navUpdatesHandler, liveNav };
}
