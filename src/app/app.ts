/**
 * The handlers the app is composed of, shared by the setup modules in
 * `src/app/`. main.ts creates them in order; a handler may only use another
 * one lazily (inside a callback), since it can be created after it.
 *
 * @module app/app
 */

import type { BulkItem } from '../bulk/bulk-item.js';
import type { CartDialogHandler } from '../cart/index.js';
import type { DataLoaderHandler } from '../data-loader/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { TradeRendererHandler } from '../rendering/index.js';
import type { SearchSortHandler } from '../search/index.js';
import type { SearchSide } from '../search/scope.js';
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
    /** Search one item by its exact name, as what to buy or what to pay with; the other field and the item scopes are cleared */
    readonly searchItem: (side: SearchSide, name: string) => void;
    /** Whether `searchItem` would find a trade (filters aside) */
    readonly hasItemTrades: (side: SearchSide, name: string) => boolean;
    /** Load the biome item rules (once) */
    readonly loadBiomes: () => void;
    /** Load the field menus' rows (once), e.g. to prefetch them */
    readonly loadMenus: () => void;
    /** The suggestion list of a search field */
    readonly getAutocomplete: (kind: 'want' | 'give') => Autocomplete;
    /** A search ran: record it in the URL, and keep it as a recent search once it settles with results */
    readonly searched: (resultCount: number) => void;
    /** Open the Buying menu on the hidden shops and owners */
    readonly showHiddenShops: () => void;
}

/** The exchange rates dialog, see `createExchangeRates` (app/exchange-rates.ts) */
export interface ExchangeRates {
    /** Load the dialog's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the dialog, loading its code first if needed */
    readonly open: () => Promise<void>;
}

/** The bulk buy planner, see `createBulkBuy` (app/bulk-buy.ts); its code loads on demand */
export interface BulkBuy {
    /** Load the dialog's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the planner for an item, loading the code first if needed */
    readonly open: (item: BulkItem) => void;
}

/** The trade details dialog, see `createTradeDetailsLoader` (app/trade-details-loader.ts) */
export interface TradeDetails {
    /** Load the dialog's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the details of a row's result (`isResult`) or cost items, loading the code first if needed */
    readonly open: (row: HTMLElement, isResult: boolean) => void;
}

/** The shop map dialog, see `createShopMap` (app/dialogs-setup.ts); its code loads on demand */
export interface ShopMap {
    /** Load the map's code (once) without opening it */
    readonly load: () => Promise<unknown>;
    /** Open the map at a shop, loading the code first if needed */
    readonly open: (x: number, y: number, z: number, world: string) => void;
    /** Open the map of the current results (ADR-043), loading the code first if needed */
    readonly openResults: () => void;
}

/** Live navigation, see `createNavigation` (app/navigation-setup.ts); its code loads on demand */
export interface Navigation {
    /** Load the navigation's code (once) without starting it */
    readonly load: () => Promise<unknown>;
    /** Render the cart dialog's Route tab, loading the code first if needed */
    readonly renderNavigateTab: () => void;
    /** While navigating: route again from the player's position */
    readonly recalculateRouteFromPlayer: () => void;
    /** While navigating: redraw the line from the player to the next stop */
    readonly updatePlayerToNextLine: () => void;
    /** While navigating: show the distance left */
    readonly updateLiveDistance: () => void;
    /** End navigation (when navigating) */
    readonly stopNavigation: () => void;
    /** Wire the cart's Start Navigation button */
    readonly setupControls: () => void;
}

/** All handlers of the app, plus the little state they share */
export interface App {
    readonly dataLoader: DataLoaderHandler;
    readonly search: SearchSortHandler;
    readonly quickSearch: QuickSearch;
    readonly renderer: TradeRendererHandler;
    readonly favoritesUI: FavoritesUIHandler;
    readonly shopMapDialog: ShopMap;
    readonly exchangeRates: ExchangeRates;
    readonly bulkBuy: BulkBuy;
    readonly tradeDetails: TradeDetails;
    readonly cart: CartDialogHandler;
    readonly navigation: Navigation;
    /** Whether the map dialog was opened from the cart (closing it goes back there) */
    mapOpenedFromCart: boolean;
    /** Called after each data load that brought new data; set by lazy code (the cheaper cart notice) */
    onShopData?: () => void;
}
