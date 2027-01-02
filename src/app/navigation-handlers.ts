/**
 * Live navigation's handlers: the nav map, live updates, the nearby-shop
 * tooltip and the navigation controls, sharing one navigation state. Loaded
 * on demand through app/maps-lazy.ts (see app/navigation-setup.ts).
 *
 * @module app/navigation-handlers
 */

import { useCartUndo } from '../cart/cart-actions.js';
import { orderCartItems } from '../cart/cart-order.js';
import { computeRoute, getAllCartStops, getRemainingStops, getRouteOrigin, syncNavProgressWithCart } from '../cart/cart-route.js';
import { withRouteOrder } from '../cart/route-order.js';
import { createRouteTimeline } from '../cart/route-timeline.js';
import { createSoldOutCheck } from '../cart/stop-availability.js';
import { DIALOG_IDS } from '../constants/selectors.js';
import { giveWay } from '../dialogs/dialog-utilities.js';
import type { LiveNavigationHandler, NavMapHandler, NavUpdatesHandler } from '../navigation/index.js';
import { createLiveNavigationHandler, createNavMapHandler, createNavState, createNavUpdatesHandler, createShopTooltipHandler } from '../navigation/index.js';
import type { RouteStop } from '../routing/route-stop.js';
import { cartStore, getConfig, navigationStore } from '../stores/index.js';
import { playerPositionService } from '../stores/player-position-service.js';
import { getRoutePlan, type RouteMode, setRoutePlan } from '../stores/route-plan-store.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import { getTradeKey } from '../trade-key.js';
import type { App } from './app.js';
import { switchTab } from './cart-tabs.js';
import { getElement } from './dom.js';
import { createRouteView } from './route-view-setup.js';

/** The live navigation handlers */
export interface NavigationHandlers {
    readonly navMapHandler: NavMapHandler;
    readonly navUpdatesHandler: NavUpdatesHandler;
    readonly liveNav: LiveNavigationHandler;
    /** New shop data: mark again the stops whose shop sold out (or sells again) in the Route tab and on the map */
    readonly shopDataChanged: () => void;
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
 * The shortest route now, to keep as a static one: the collected stops first,
 * then the open ones planned from the player (or spawn), steps first
 * @returns Trade keys
 */
function shortestOrder(): string[] {
    const { completedKeys } = routeProgressStore.progress;
    const active = cartStore.items.filter(item => item.quantity > 0);
    const isDone = (key: string): boolean => completedKeys.has(key);
    const open = orderCartItems(active.filter(item => !isDone(getTradeKey(item.trade))), getRouteOrigin());
    return [...active.filter(item => isDone(getTradeKey(item.trade))), ...open].map(item => getTradeKey(item.trade));
}

/**
 * Redraw what shows the route after its mode or order changed
 * @param app - The app's handlers
 */
function refreshRoute(app: App): void {
    app.navigation.renderNavigateTab();
    if (navigationStore.isActive) {
        app.navigation.recalculateRouteFromPlayer();
        app.navigation.updatePlayerToNextLine();
        app.navigation.updateLiveDistance();
    }
}

/**
 * Choose the route's mode: static keeps the order shown now (from the player
 * while navigating), dynamic plans it again as the player moves
 * @param app - The app's handlers
 * @param mode - The mode
 */
function chooseRouteMode(app: App, mode: RouteMode): void {
    if (getRoutePlan().mode === mode) { return; }
    // The dynamic route as shown now: from the player while navigating
    setRoutePlan({ mode, order: mode === 'static' ? shortestOrder() : [] });
    refreshRoute(app);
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
    if (routeProgressStore.progress.completedKeys.has(key)) {
        routeProgressStore.unmarkStopComplete(key);
    } else {
        routeProgressStore.markStopComplete(key);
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
 * A stop ticked off was bought: take it out of the cart (with Undo) and redraw
 * what shows the cart and the route. Ticked off here on arrival or by hand, or
 * in the game (an older sync server passes the tick on as it is)
 * @param app - The app's handlers
 */
function takeOutBought(app: App): void {
    const { completedKeys } = routeProgressStore.progress;
    if (!cartStore.items.some(item => completedKeys.has(getTradeKey(item.trade)))) { return; }
    useCartUndo((undo) => {
        undo.removeBought(() => {
            app.cart.renderCartDialog();
            refreshRoute(app);
        });
    });
}

/** The navigation's shared state */
type NavState = ReturnType<typeof createNavState>;

/**
 * The tooltip of the shop the player stands near while navigating
 * @param navState - The navigation's shared state
 * @returns What updates it
 */
function createNearbyTooltip(navState: NavState): ReturnType<typeof createShopTooltipHandler> {
    return createShopTooltipHandler({
        getRoute: () => navState.currentRoute.length > 0 ? navState.currentRoute : computeRoute(navigationStore.playerPosition, true),
        getActiveCartItemsAtLocation: (x: number, z: number) => cartStore.items.filter(item =>
            item.trade.x === x &&
            item.trade.z === z &&
            !routeProgressStore.progress.completedKeys.has(getTradeKey(item.trade))
        ),
        getTooltipElement: () => document.querySelector('#nav-shop-tooltip'),
        getPlayerPosition: () => navigationStore.playerPosition,
        getSession: () => navState.session,
    });
}

/**
 * What new shop data does to the route: the Route tab and the map's stop
 * markers mark again the stops whose shop sold out (or sells again)
 * @param navState - The navigation's shared state
 * @param handlers - The Route tab's renderer and the nav map
 * @param handlers.liveNav - Renders the Route tab
 * @param handlers.navMapHandler - Draws the stop markers
 * @returns What to call after each shop data load
 */
function createShopDataChanged(navState: NavState, handlers: Pick<NavigationHandlers, 'liveNav' | 'navMapHandler'>): () => void {
    return () => {
        handlers.liveNav.renderNavigateTab();
        // The stops' markers are kept and redrawn in place (ADR-065): only a stop that sold out, or sells again, changes
        if (navState.map) {
            handlers.navMapHandler.createRouteMarkersUnified([...navState.currentWorldRoute], navState.centerTileX, navState.centerTileZ, routeProgressStore.progress.completedKeys);
        }
    };
}

/**
 * Create the navigation handlers and wire the navigation dialog's controls
 * @param app - The app's handlers
 * @returns Nav map, live updates and live navigation handlers
 */
export function createNavigationHandlers(app: App): NavigationHandlers {
    const navState = createNavState();
    // Bought stops leave the cart: those ticked off from now on, and those ticked off before
    routeProgressStore.onProgressChange(() => { takeOutBought(app); });
    takeOutBought(app);
    const isSoldOut = createSoldOutCheck(() => app.dataLoader.getAllTrades());

    // The stops of the Route tab and the nav panel: only navigation draws them
    const createStop = createRouteTimeline({
        isSoldOut,
        toggleStopCompletion: (stop, route) => { toggleStopCompletion(app, stop, route); },
        showOnMap: (stop, y) => {
            app.mapOpenedFromCart = true;
            // The cart comes back when the map closes, the focus on this stop
            giveWay(getElement<HTMLDialogElement>(DIALOG_IDS.CART));
            app.shopMapDialog.openShop(stop.x, y, stop.z, stop.world);
        },
    });

    const updateNearbyShopTooltip = createNearbyTooltip(navState);

    const navMapHandler = createNavMapHandler(navState, {
        navigationStore,
        toggleStopCompletion: (stop, route) => { toggleStopCompletion(app, stop, route); },
        onUserMove: () => { liveNav.switchToManualMode(); },
        centerMapOnPlayer: () => navUpdatesHandler.centerMapOnPlayer(),
        drawPlayerLayers: () => { navUpdatesHandler.drawPlayerLayers(); },
        routeProgress: routeProgressStore,
        isSoldOut: stop => stop.cartItem !== undefined && isSoldOut(stop.cartItem.trade),
    });

    const navUpdatesHandler = createNavUpdatesHandler(navState, {
        navigationStore,
        cartStore,
        navMapHandler,
        computeRoute,
        getAllCartStops,
        playerPositionService,
        routeProgress: routeProgressStore,
        renderCartDialog: () => app.cart.renderCartDialog(),
        getTrades: () => app.dataLoader.getAllTrades(),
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
        routeMode: () => getRoutePlan().mode,
        setRouteMode: (mode) => { chooseRouteMode(app, mode); },
        replanRoute: () => {
            setRoutePlan({ mode: 'static', order: shortestOrder() });
            refreshRoute(app);
        },
        switchTab: (tab) => { switchTab(app, tab); },
        createTimelineStop: (stop, stopIndex, route, _previousStop, forNavPanel) => createStop(stop, stopIndex, route, forNavPanel),
        renderCartDialog: () => app.cart.renderCartDialog(),
        getConfig: () => getConfig(),
        cartStoreUniqueCount: () => cartStore.uniqueCount,
        routeView: createRouteView(app, { shown: () => { liveNav.showMap(); }, hidden: () => { liveNav.hideMap(); } }),
    });
    liveNav.setupNavigationControls();

    return { navMapHandler, navUpdatesHandler, liveNav, shopDataChanged: createShopDataChanged(navState, { liveNav, navMapHandler }) };
}
