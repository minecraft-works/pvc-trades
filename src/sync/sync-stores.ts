/**
 * The app's stores as synced collections (ADR-045): how each is read as
 * entries, shown from entries and watched for the user's changes.
 * - cart: entries become trades of the current shop data, once it is fresh;
 *   a trade whose price changed is replaced by the current one (and the
 *   replacement synced); one not sold any more stays in the account, unshown;
 * - progress: waits for the cart, whose keys it refers to;
 * - route: published after every cart change and mode change (ADR-050): the
 *   mode, and the order (a static route's, or a dynamic one's from spawn);
 *   another device's mode and static order are taken in;
 * - watchlist, hidden shops and the preferences: as they are.
 *
 * @module sync/sync-stores
 */

import * as v from 'valibot';

import type { App } from '../app/app.js';
import type { CartItem } from '../cart/cart-item.js';
import { orderCartItems } from '../cart/cart-order.js';
import { orderRouteItems } from '../cart/cart-route.js';
import { resolveShare } from '../cart/share-resolve.js';
import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { CartValueSchema, ROUTE_KEY, RouteValueSchema, type SyncCollection, type SyncEntry } from '../contracts/sync-values.js';
import { bookmarksStore } from '../stores/bookmarks-store.js';
import { isFlipAlertOn, onFlipAlertChange, setFlipAlertOn } from '../stores/flip-alert-store.js';
import type { HiddenShopsStore } from '../stores/hidden-shops-store.js';
import { cartStore, favoritesStore, navigationStore } from '../stores/index.js';
import { myPositionStore } from '../stores/my-position-store.js';
import { getRoutePlan, onRoutePlanChange, rememberRoutePlan, setRoutePlan } from '../stores/route-plan-store.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import { getTradeKey } from '../trade-key.js';
import type { SyncAdapter, SyncClient } from './sync-client.js';
import {
    bookmarkEntries,
    bookmarkItems,
    canonicalJson,
    cartEntries,
    cartQuantity,
    type EntryMap,
    hiddenEntries,
    hiddenItems,
    prefsEntries,
    prefsOf,
    progressEntries,
    tradeSnapshot,
    watchlistEntries,
    watchlistItems,
} from './sync-entries.js';

/** A synced cart entry this device can't show: its trade isn't sold any more */
export interface UnresolvedCartEntry {
    readonly key: string;
    /** "Elytra at 10, 64, -20" */
    readonly label: string;
}

/** The stores, ready to sync */
export interface SyncStores {
    readonly adapters: readonly SyncAdapter[];
    /**
     * Start telling the client about the user's changes (once per page; the getters are read at each change).
     * A change of the cart also publishes the route, once the cart showed the account's (`syncedRoute` is defined).
     */
    readonly listen: (client: () => SyncClient | undefined, syncedRoute: () => EntryMap | undefined) => void;
    /** The shop data is fresh: the cart and progress can be synced */
    readonly setCartReady: () => void;
    /** Synced cart entries this device can't show */
    readonly unresolvedCart: (desired: EntryMap) => UnresolvedCartEntry[];
    /** The planned route as an operation, when it differs from the synced one */
    readonly routeOps: (synced: EntryMap) => SyncEntry[];
    /** Take in the account's route: its mode and a static route's order */
    readonly applyRoute: (synced: EntryMap) => void;
}

/** What the stores need */
export interface SyncStoresDeps {
    readonly app: App;
    readonly hiddenShops: HiddenShopsStore;
    /** Operations to send that no store holds (cart trades replaced after a price change) */
    readonly queue: (ops: readonly SyncEntry[]) => void;
}

/**
 * Redraw what shows the cart and the route, as ticking a stop does (app/navigation-handlers.ts)
 * @param app - The app's handlers
 */
function refreshCartViews(app: App): void {
    const dialog = document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.CART}`);
    if (dialog?.open) {
        app.cart.renderCartDialog();
        if (document.querySelector('#tab-navigate')?.getAttribute('aria-selected') === 'true') { app.navigation.renderNavigateTab(); }
    }
    if (navigationStore.isActive) {
        app.navigation.recalculateRouteFromPlayer();
        app.navigation.updatePlayerToNextLine();
        app.navigation.updateLiveDistance();
    }
}

/**
 * Whether two carts hold the same trades in the same amounts and order
 * @param a - Cart
 * @param b - Cart
 * @returns True when equal
 */
function sameCart(a: readonly CartItem[], b: readonly CartItem[]): boolean {
    return a.length === b.length && a.every((item, index) => item.trade === b[index]?.trade && item.quantity === b[index].quantity);
}

/**
 * The cart for synced entries: the cart's own trades first (in their order), then the
 * new ones from the shop data, then replacements of trades whose price changed
 * @param entries - Synced cart entries
 * @param app - The app (its shop data)
 * @returns Items, and the operations that sync the replacements
 */
function cartFromEntries(entries: EntryMap, app: App): { items: CartItem[]; ops: SyncEntry[] } {
    const current = new Map(cartStore.items.map(item => [getTradeKey(item.trade), item]));
    const items: CartItem[] = [];
    for (const [key, item] of current) {
        const quantity = cartQuantity(entries.get(key));
        if (quantity !== undefined) { items.push({ trade: item.trade, quantity }); }
    }
    const missing: [string, number][] = [];
    for (const [key, value] of entries) {
        const quantity = cartQuantity(value);
        if (current.has(key) || quantity === undefined) { continue; }
        const trade = app.dataLoader.getTradeByKey(key);
        if (trade) { items.push({ trade, quantity }); } else { missing.push([key, quantity]); }
    }
    if (missing.length === 0) { return { items, ops: [] }; }
    const { changed } = resolveShare({ i: missing.map(([key, quantity]) => [key, Math.max(1, quantity)]) }, {
        byKey: key => app.dataLoader.getTradeByKey(key),
        all: () => app.dataLoader.getAllTrades(),
    });
    const ops = changed.flatMap(({ key, trade, quantity }): SyncEntry[] => [
        { c: 'cart', k: key },
        { c: 'cart', k: getTradeKey(trade), v: { q: quantity, t: tradeSnapshot(trade) } },
    ]);
    return { items: [...items, ...changed.map(({ trade, quantity }) => ({ trade, quantity }))], ops };
}

/**
 * The route to publish (ADR-050): a static one's order (kept as the cart changed it), or a dynamic one's from spawn
 * @returns Mode, order and the flip's or chain's steps at its start
 */
function plannedRoute(): { readonly mode: 'dynamic' | 'static'; readonly order: string[]; readonly fixed: number } {
    const { mode } = getRoutePlan();
    if (mode === 'static') {
        const order = orderRouteItems().map(item => getTradeKey(item.trade));
        rememberRoutePlan({ mode, order });
        return { mode, order, fixed: 0 };
    }
    const items = orderCartItems(cartStore.items.filter(item => item.quantity > 0));
    return { mode, order: items.map(item => getTradeKey(item.trade)), fixed: items.filter(item => item.step !== undefined).length };
}

/**
 * The player name saved for live navigation
 * @returns Name, or '' without one
 */
function savedPlayerName(): string {
    try {
        return localStorage.getItem(STORAGE_KEYS.NAV_PLAYER) ?? '';
    } catch {
        return '';
    }
}

/**
 * Change the player name the way the Route tab's field does, so Nearby and navigation follow
 * @param name - New name
 */
function setPlayerName(name: string): void {
    const input = document.querySelector<HTMLInputElement>(SELECTORS.PLAYER_NAME_INPUT);
    if (input) {
        input.value = name;
        input.dispatchEvent(new Event('input'));
    }
    myPositionStore.setPlayerName(name);
}

/**
 * The adapters of the stores that sync as they are, and of the cart and progress once the cart is ready
 * @param deps - The app, the hidden shops store and a queue for extra operations
 * @param isCartReady - Whether the shop data is fresh, so the cart can be read
 * @returns Adapters
 */
function storeAdapters(deps: SyncStoresDeps, isCartReady: () => boolean): SyncAdapter[] {
    const { app, hiddenShops } = deps;
    return [
        {
            collection: 'watchlist',
            read: () => watchlistEntries(favoritesStore.getAll()),
            write: (entries) => {
                favoritesStore.replaceAll(watchlistItems(entries));
                // The watchlist's badge and the rows' stars follow its own actions only, not the store
                app.favoritesUI.updateFavoritesBadge();
                app.search.search();
            },
        },
        {
            collection: 'hidden',
            read: () => hiddenEntries(hiddenShops.getAll()),
            write: (entries) => { hiddenShops.replaceAll(hiddenItems(entries)); },
        },
        {
            collection: 'bookmarks',
            read: () => { bookmarksStore.ensureLoaded(); return bookmarkEntries(bookmarksStore.getAll()); },
            write: (entries) => {
                bookmarksStore.replaceAll(bookmarkItems(entries));
                app.bookmarksUI.updateBadge(bookmarksStore.getAll().length);
            },
        },
        {
            collection: 'prefs',
            read: () => prefsEntries({ player: savedPlayerName(), flipAlerts: isFlipAlertOn() }),
            write: (entries) => {
                const prefs = prefsOf(entries);
                if (savedPlayerName().trim() !== prefs.player) { setPlayerName(prefs.player); }
                if (isFlipAlertOn() !== prefs.flipAlerts) { setFlipAlertOn(prefs.flipAlerts); }
            },
        },
        {
            collection: 'cart',
            read: () => (isCartReady() ? cartEntries(cartStore.items) : undefined),
            write: (entries) => {
                const { items, ops } = cartFromEntries(entries, app);
                if (!sameCart(items, cartStore.items)) { cartStore.replaceAll(items); }
                deps.queue(ops);
                refreshCartViews(app);
            },
        },
        {
            collection: 'progress',
            read: () => (isCartReady() ? progressEntries(routeProgressStore.progress.completedKeys) : undefined),
            write: (entries) => {
                routeProgressStore.syncProgress(new Set(entries.keys()), routeProgressStore.progress.currentIndex);
                refreshCartViews(app);
            },
        },
    ];
}

/**
 * Set up the stores for syncing
 * @param deps - The app, the hidden shops store and a queue for extra operations
 * @returns Adapters and their wiring
 */
export function createSyncStores(deps: SyncStoresDeps): SyncStores {
    const { app, hiddenShops } = deps;
    let cartReady = false;

    let applyingRoute = false;

    function routeOps(synced: EntryMap): SyncEntry[] {
        if (!cartReady) { return []; }
        const planned = plannedRoute();
        const current = v.safeParse(RouteValueSchema, synced.get(ROUTE_KEY));
        const same = current.success && canonicalJson(current.output.order) === canonicalJson(planned.order)
            && (current.output.mode ?? 'dynamic') === planned.mode && (current.output.fixed ?? 0) === planned.fixed;
        return same ? [] : [{ c: 'route', k: ROUTE_KEY, v: { ...planned, at: Date.now() } }];
    }

    function applyRoute(synced: EntryMap): void {
        const parsed = v.safeParse(RouteValueSchema, synced.get(ROUTE_KEY));
        if (!parsed.success) { return; }
        const mode = parsed.output.mode ?? 'dynamic';
        applyingRoute = true;
        try {
            setRoutePlan({ mode, order: mode === 'static' ? parsed.output.order : [] });
        } finally {
            applyingRoute = false;
        }
    }

    const adapters = storeAdapters(deps, () => cartReady);

    return {
        adapters,
        routeOps,
        applyRoute,
        listen: (client, syncedRoute) => {
            const changed = (collection: SyncCollection) => (): void => { client()?.localChanged(collection); };
            favoritesStore.onChange(changed('watchlist'));
            hiddenShops.onChange(changed('hidden'));
            bookmarksStore.onChange(changed('bookmarks'));
            cartStore.onChange(() => {
                const current = client();
                // A cart shown from the account is published by the device that changed it
                if (!current || current.isApplying()) { return; }
                current.localChanged('cart');
                const synced = syncedRoute();
                if (synced) { current.queue(routeOps(synced)); }
            });
            onRoutePlanChange(() => {
                // The page that changed the mode redraws itself; another device's change is shown here
                if (applyingRoute) { refreshCartViews(app); }
                const current = client();
                const synced = syncedRoute();
                if (current && synced && !applyingRoute) { current.queue(routeOps(synced)); }
            });
            routeProgressStore.onProgressChange(changed('progress'));
            onFlipAlertChange(changed('prefs'));
            myPositionStore.onChange(changed('prefs'));
            document.querySelector(SELECTORS.PLAYER_NAME_INPUT)?.addEventListener('input', changed('prefs'));
        },
        setCartReady: () => { cartReady = true; },
        unresolvedCart: (desired) => {
            const shown = new Set(cartStore.items.map(item => getTradeKey(item.trade)));
            return [...desired].filter(([key]) => !shown.has(key)).map(([key, value]) => {
                const parsed = v.safeParse(CartValueSchema, value);
                const label = parsed.success ? `${parsed.output.t.result} at ${parsed.output.t.x}, ${parsed.output.t.y}, ${parsed.output.t.z}` : key;
                return { key, label };
            });
        },
    };
}
