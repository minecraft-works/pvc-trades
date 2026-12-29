/**
 * The handlers the app is composed of, shared by the setup modules in
 * `src/app/`. main.ts creates them in order; a handler may only use another
 * one lazily (inside a callback), since it can be created after it.
 *
 * @module app/app
 */

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import type { BookmarksUIHandler } from '../bookmarks/bookmarks-ui-view.js';
import type { CartDialogHandler } from '../cart/index.js';
import type { DataLoaderHandler } from '../data-loader/index.js';
import type { OpportunityTab } from '../dialogs/rates-flips-dialogs.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import type { PlacedMark, ShopPosition } from '../map/result-shops.js';
import type { ResultsViewRequest } from '../map/shop-map-dialog.js';
import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { TradeRendererHandler } from '../rendering/index.js';
import type { SearchSortHandler } from '../search/index.js';
import type { PictureFilter, SearchSide } from '../search/scope.js';
import type { ShopFilter } from '../search/shop-filter.js';
import type { Trade } from '../types.js';
import type { ViewShow } from '../views/gallery-filter.js';
import type { MapPlace } from '../views/map-entry.js';
import type { ViewId } from '../views/views.js';

/** The quick search, see `createQuickSearch` (app/quick-search-setup.ts) */
export interface QuickSearch {
    /** Set up the field menus, scope pills and URL sync (must run before data loads) */
    readonly setup: () => void;
    /** Item names for autocomplete ("want" for Buying, "give" for Paying) */
    readonly getSuggestionNames: (kind: 'want' | 'give') => readonly string[];
    /** Show all trades of one shop or owner in the Trades view: the view and the search are one history step */
    readonly showShopTrades: (filter: ShopFilter) => void;
    /** Search one item by its exact name, as what to buy or what to pay with; the other field and the item scopes are cleared */
    readonly searchItem: (side: SearchSide, name: string) => void;
    /** Show the trades that sell one map art picture in the Trades view (its tag): the view and the search are one history step */
    readonly showPictureTrades: (picture: PictureFilter) => void;
    /** Show one item's trades in the Trades view (from a gallery's "N trades →"): the view and the search are one history step, so Back returns to the view and the search before */
    readonly showItemTrades: (side: SearchSide, name: string) => void;
    /** Whether `searchItem` would find a trade (filters aside) */
    readonly hasItemTrades: (side: SearchSide, name: string) => boolean;
    /** Load the biome item rules (once) */
    readonly loadBiomes: () => void;
    /** The suggestion list of a search field */
    readonly getAutocomplete: (kind: 'want' | 'give') => Autocomplete;
    /** A search ran: record it in the URL, and keep it as a recent search once it settles with results */
    readonly searched: (resultCount: number) => void;
    /** Open the Buying menu on the hidden shops and owners */
    readonly showHiddenShops: () => void;
}

/** A dialog of the exchange rates chunk: the Exchange rates or the Opportunities dialog (`flips`) */
export type ExchangeDialog = 'rates' | 'flips';

/** The Exchange rates and Opportunities dialogs, see `createExchangeRates` (app/exchange-rates.ts) */
export interface ExchangeRates {
    /** Load the dialogs' code (once) without opening one */
    readonly load: () => Promise<unknown>;
    /** Open one of the dialogs, loading their code first if needed; the Opportunities dialog on a tab (default Bargains) */
    readonly open: (dialog: ExchangeDialog, tab?: OpportunityTab) => Promise<void>;
}

/** The bulk planner, see `createBulkTrade` (app/bulk-trade.ts); its code loads on demand */
export interface BulkTrade {
    /** Plan buying an item of the Buying field's results ("buy"), or selling one of the Paying field's ("pay"), loading the code first if needed */
    readonly openFromSearch: (side: SearchSide) => void;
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
    /** Open the map on one shop alone, selected (a route stop, a flip), loading the code first if needed; `title` names a place that isn't a shop (map art) */
    readonly openShop: (x: number, y: number, z: number, world: string, title?: string) => void;
    /** Open the map on one personal bookmark alone, drawn with its coloured bookmark icon */
    readonly openBookmark: (bookmark: BookmarkItem) => void;
    /** Open the map on several titled places at once (everywhere an item was seen), loading the code first if needed; drawn as the item when `draw` is given */
    readonly openPlaces: (places: readonly MapPlace[], draw?: PlacedMark['draw']) => void;
    /** Show the map of the current results in the Map view, not as a modal (ADR-058), loading the code first if needed; with a shop (a row's), on it, selected; kept: looking where it looks (or looked), its shop selected, read when it is drawn (`ResultsViewRequest`) */
    readonly showResultsView: (request: ResultsViewRequest) => void;
    /** Back or Forward within the Map view: its map as the entry (`history.state`) left it */
    readonly restoreResultsView: (entry: unknown) => void;
    /** Close the map opened as a modal: Back, ending its history entry */
    readonly closeModal: () => void;
}

/** What shows and hides a view other than the trades (ADR-058) */
export interface ViewHandler {
    /** Show the view in its panel, in place of the trades; the Map view opens on a shop when given one (a row's) */
    readonly show: (shop?: ShopPosition) => void;
    /** Hide it: another view shows */
    readonly hide: () => void;
    /** The search ran again while the view shows */
    readonly searched?: () => void;
    /** Escape leaves the view (back to the view before), when no field, menu or modal has it */
    readonly leavesOnEscape?: boolean;
    /** Back or Forward within the view: show what the entry (`history.state`) says (the Map view's look and shop) */
    readonly restore?: (entry: unknown) => void;
    /** A gallery's layer on the Map view (Collectables, Art), if it has one */
    readonly mapLayer?: MapLayerSource;
}

/** A gallery view's layer on the Map view (ADR-058 §2a): its items for the search, drawn as themselves */
export interface MapLayerSource {
    /** What one item is, and more than one, for the map's title: ["picture", "pictures"] */
    readonly noun: readonly [string, string];
    /** Its items in the search's shops, where players placed them, or both, loading what it needs first; rejects when that can't be had */
    readonly marks: (show: ViewShow) => Promise<readonly PlacedMark[]>;
}

/** The view tabs, see `createViews` (app/views-setup.ts) */
export interface Views {
    /** Make a view's tab usable with what shows and hides it; an address naming the view shows it now */
    readonly enable: (view: ViewId, handler: ViewHandler) => void;
    /** Turn a view off (the Route view when navigation ends): its tab goes, and if it shows, the view before comes back */
    readonly disable: (view: ViewId) => void;
    /** Count a view's items in the search's trades, for its tab (shown while the search narrows); undefined for not known yet */
    readonly setCounter: (view: ViewId, count: (trades: readonly Trade[]) => number | undefined) => void;
    /** Show a view, with a history entry; the Map view on a shop when given one (a row's) */
    readonly show: (view: ViewId, shop?: ShopPosition) => void;
    /** A step on the shown view's map (a shop picked, the shop put away): a history entry with what it shows, so Back returns to the one before */
    readonly step: (shown: object) => void;
    /** Keep something in the current history entry without a new one (where the Map view's map looks) */
    readonly note: (patch: object) => void;
    /** Leave the view shown (its ✕, Escape): back to the view before when this page showed it, else to the trades */
    readonly back: () => void;
    /** A view's code failed to load: if it is the one chosen, the step that chose it is undone (Back to the view before), or, for an address that named it, the trades show in its place (no new history entry) */
    readonly fallBack: (view: ViewId) => void;
    /** The view shown */
    readonly current: () => ViewId;
    /** A search ran: count again, and tell the view shown */
    readonly searched: () => void;
    /** A view's layer on the Map view (a gallery's), while the view is enabled */
    readonly layer: (view: ViewId) => MapLayerSource | undefined;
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
    readonly bookmarksUI: BookmarksUIHandler;
    readonly favoritesUI: FavoritesUIHandler;
    readonly shopMapDialog: ShopMap;
    readonly exchangeRates: ExchangeRates;
    readonly bulk: BulkTrade;
    readonly tradeDetails: TradeDetails;
    readonly cart: CartDialogHandler;
    readonly navigation: Navigation;
    readonly views: Views;
    /** Whether the map dialog was opened from the cart (closing it goes back there) */
    mapOpenedFromCart: boolean;
    /** Called after each data load that brought new data; set by lazy code (the cheaper cart notice) */
    onShopData?: () => void;
}
