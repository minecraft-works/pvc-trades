/**
 * The handlers the app is composed of, shared by the setup modules in
 * `src/app/`. main.ts creates them in order; a handler may only use another
 * one lazily (inside a callback), since it can be created after it.
 *
 * @module app/app
 */

import type { CartDialogHandler } from '../cart/index.js';
import type { DataLoaderHandler } from '../data-loader/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import type { ShopMapDialogHandler } from '../map/index.js';
import type { LiveNavigationHandler, NavMapHandler, NavUpdatesHandler } from '../navigation/index.js';
import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { TradeRendererHandler } from '../rendering/index.js';
import type { SearchSortHandler } from '../search/index.js';
import type { ShopLocation } from '../search/shop-filter.js';
import type { ShopFilter } from '../types.js';

/** The quick search, see `createQuickSearch` (app/quick-search-setup.ts) */
export interface QuickSearch {
    /** Set up the field menus, scope pills and URL sync (must run before data loads) */
    readonly setup: () => void;
    /** Item names for autocomplete ("want" for Buying, "give" for Paying) */
    readonly getSuggestionNames: (kind: 'want' | 'give') => readonly string[];
    /** Shops with something in stock, for the dots on the map */
    readonly getShopLocations: () => readonly ShopLocation[];
    /** Show all trades of one shop or owner */
    readonly showShopTrades: (filter: ShopFilter) => void;
    /** Show every new trade */
    readonly showNewTrades: () => void;
    /** Load the biome item rules (once) */
    readonly loadBiomes: () => void;
    /** The suggestion list of a search field */
    readonly getAutocomplete: (kind: 'want' | 'give') => Autocomplete;
    /** Record the current search in the URL */
    readonly recordUrl: () => void;
}

/** The exchange rates dialog, see `createExchangeRates` (app/exchange-rates.ts) */
export interface ExchangeRates {
    /** Load the dialog's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the dialog, loading its code first if needed */
    readonly open: () => Promise<void>;
}

/** The trade details dialog, see `createTradeDetailsLoader` (app/trade-details-loader.ts) */
export interface TradeDetails {
    /** Load the dialog's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the details of a row's result (`isResult`) or cost items, loading the code first if needed */
    readonly open: (row: HTMLElement, isResult: boolean) => void;
}

/** The live navigation handlers, see `createNavigation` (app/navigation-setup.ts) */
export interface Navigation {
    readonly navMapHandler: NavMapHandler;
    readonly navUpdatesHandler: NavUpdatesHandler;
    readonly liveNav: LiveNavigationHandler;
}

/** The daily deals dashboard, see `createDashboard` (app/dialogs-setup.ts); its code loads on demand */
export interface Dashboard {
    /**
     * Compare with the baseline snapshot and show the dashboard (once the visit has current data)
     * @param options - What else to do
     * @param options.saveSnapshot - Also save the trades as a baseline for later visits
     */
    readonly show: (options: { readonly saveSnapshot: boolean }) => void;
    /** Render it again after the new trades changed; nothing before it was shown */
    readonly update: () => void;
}

/** All handlers of the app, plus the little state they share */
export interface App {
    readonly dataLoader: DataLoaderHandler;
    readonly search: SearchSortHandler;
    readonly quickSearch: QuickSearch;
    readonly renderer: TradeRendererHandler;
    readonly favoritesUI: FavoritesUIHandler;
    readonly dashboardUI: Dashboard;
    readonly shopMapDialog: ShopMapDialogHandler;
    readonly exchangeRates: ExchangeRates;
    readonly tradeDetails: TradeDetails;
    readonly cart: CartDialogHandler;
    readonly navigation: Navigation;
    /** Whether the map dialog was opened from the cart (closing it goes back there) */
    mapOpenedFromCart: boolean;
}
