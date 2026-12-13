/**
 * Quick search: the field menus (with the recent searches), scope pills, URL
 * sync and the suggestion lists they draw from (cached per trade list).
 *
 * @module app/quick-search-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { FieldMenuDeps } from '../quick-search/field-menu-deps.js';
import { createLazyAutocomplete } from '../quick-search/lazy-autocomplete.js';
import { createLazyFieldMenu, type FieldMenuModule } from '../quick-search/lazy-field-menu.js';
import type { ScopePills } from '../quick-search/scope-pills.js';
import { EXCLUDE_SUBMENU_ID, HIDDEN_SUBMENU_ID } from '../quick-search/submenu-ids.js';
import type { UrlSearchState, UrlSync } from '../quick-search/url-sync.js';
import { createUrlSync } from '../quick-search/url-sync.js';
import { loadBiomeRules } from '../search/biomes.js';
import { updateClearButtonVisibility } from '../search/index.js';
import { collectItemNames, toExactQuery } from '../search/query.js';
import { EMPTY_SCOPE, isScopeActive, removeLastPill, type SearchSide } from '../search/scope.js';
import { collectShopSuggestions, type ShopSuggestion } from '../search/shop-filter.js';
import { createTradeFilter } from '../search/trade-filter.js';
import { searchScopeStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import type { ShopFilter, Trade } from '../types.js';
import type { App, QuickSearch } from './app.js';
import { CLEAR_SEARCH_GIVE_ID, CLEAR_SEARCH_WANT_ID, getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { setupHiddenShops } from './hidden-shops-setup.js';
import { createReportingUse } from './lazy-feature.js';
import { loadOnceKeeping } from './load-once.js';
import { describeNearbyFilter, getDistanceOrigin, getNearbySubmenu, loadNearby, setupNearby } from './nearby-setup.js';
import { createRecentSearches } from './recent-searches-setup.js';

/**
 * The distance origin as a string, to tell when it moved
 * @returns Key of the current origin
 */
function getOriginKey(): string {
    return JSON.stringify(getDistanceOrigin());
}

/**
 * Create the quick search
 * @param app - The app's handlers
 * @returns The quick search; call `setup()` once the DOM is ready
 */
export function createQuickSearch(app: App): QuickSearch {
    let scopePills: ScopePills | undefined;
    let urlSync: UrlSync;
    let wantAutocomplete: Autocomplete;
    let giveAutocomplete: Autocomplete;
    const recentSearches = createRecentSearches({
        getState: () => ({
            buy: getElement<HTMLInputElement>(SEARCH_WANT_ID).value,
            pay: getElement<HTMLInputElement>(SEARCH_GIVE_ID).value,
            scope: searchScopeStore.get(),
        }),
        restore: (state) => { applySearchState(state, true); },
        refreshMenus,
    });
    // True while URL state is being applied, which runs its own search (or none before data loads)
    let applyingSearchState = false;
    /** Whether the biome item rules were asked for, see loadBiomes */
    let biomesRequested = false;
    /** The distance origin the last position change saw, see onPositionChanged */
    let lastOriginKey = '';
    let suggestionSource: { trades: readonly Trade[]; names: ReturnType<typeof collectItemNames> } | undefined;
    let shopSuggestionSource: { trades: readonly Trade[]; suggestions: readonly ShopSuggestion[] } | undefined;
    const fieldMenus = loadOnceKeeping((): Promise<FieldMenuModule> => import('../quick-search/field-menu.js'));
    // The menus themselves; once in, they tell when one opens or closes
    const searchMenus = loadOnceKeeping(async () => {
        const module = await import('./search-menu-lazy.js');
        module.onMenuVisibilityChange(onMenuVisibilityChanged);
        return module;
    });
    const excludeMenu = loadOnceKeeping(() => import('../quick-search/exclude-menu.js'));
    const scopePillsModule = loadOnceKeeping(() => import('../quick-search/scope-pills.js'));
    // What the user is waiting for: a failed load is told in a toast and tried again at the next use
    const useFieldMenus = createReportingUse(fieldMenus, 'the search menu');
    const useSearchMenus = createReportingUse(searchMenus, 'the search menu');
    const useExcludeMenu = createReportingUse(excludeMenu, 'the search menu');
    const useScopePills = createReportingUse(scopePillsModule, 'the search filters');

    /**
     * Item names for autocomplete, recomputed only when the trade list changes
     * @param kind - "want" for Buying names, "give" for Paying names
     * @returns Unique item names
     */
    function getSuggestionNames(kind: 'want' | 'give'): readonly string[] {
        const trades = app.dataLoader.getAllTrades();
        if (suggestionSource?.trades !== trades) {
            suggestionSource = { trades, names: collectItemNames(trades) };
        }
        return suggestionSource.names[kind];
    }

    /**
     * Shop and owner suggestions, recomputed only when the trade list changes
     * @returns One suggestion per owner and per named shop
     */
    function getShopSuggestions(): readonly ShopSuggestion[] {
        const trades = app.dataLoader.getAllTrades();
        if (shopSuggestionSource?.trades !== trades) {
            shopSuggestionSource = { trades, suggestions: collectShopSuggestions(trades) };
        }
        return shopSuggestionSource.suggestions;
    }

    /**
     * Show all trades of one shop: clears the search terms, lenses and filters and sets the shop filter
     * @param filter - Shop or owner to show
     */
    function showShopTrades(filter: ShopFilter): void {
        // Leaving the map for the results, not returning to the cart
        app.mapOpenedFromCart = false;
        document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG)?.close();
        // A flip's shop opens the map over the Flips dialog
        document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.FLIPS}`)?.close();
        applySearchState({ buy: '', pay: '', scope: { ...EMPTY_SCOPE, shop: filter } }, true);
    }

    /**
     * Search one item by its exact name. Lenses, biomes, the shop and the price
     * change would hide its other trades, so only the filters stay.
     * @param side - "buy" to find who sells it, "pay" to find who takes it as payment
     * @param name - Item name, e.g. "Red wool"
     */
    function searchItem(side: SearchSide, name: string): void {
        const query = toExactQuery(name);
        const scope = { ...EMPTY_SCOPE, filters: searchScopeStore.get().filters };
        applySearchState({ buy: side === 'buy' ? query : '', pay: side === 'pay' ? query : '', scope }, true);
    }

    /**
     * Whether {@link searchItem} would find a trade (filters aside)
     * @param side - "buy" or "pay"
     * @param name - Item name
     * @returns True when some trade in stock sells it or takes it as payment
     */
    function hasItemTrades(side: SearchSide, name: string): boolean {
        const query = toExactQuery(name);
        const filter = createTradeFilter(side === 'buy' ? query : '', side === 'pay' ? query : '');
        return app.dataLoader.getAllTrades().some(trade => filter(trade) !== undefined);
    }

    /**
     * Put search terms and the search scope into the search UI, e.g. from the URL
     * @param state - Buying/Paying terms and scope
     * @param runSearch - Whether to re-run the search
     */
    function applySearchState(state: UrlSearchState, runSearch: boolean): void {
        const wantInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
        const giveInput = getElement<HTMLInputElement>(SEARCH_GIVE_ID);
        wantInput.value = state.buy;
        giveInput.value = state.pay;
        applyingSearchState = true;
        searchScopeStore.set(state.scope);
        applyingSearchState = false;
        updateClearButtonVisibility(wantInput, CLEAR_SEARCH_WANT_ID);
        updateClearButtonVisibility(giveInput, CLEAR_SEARCH_GIVE_ID);
        wantAutocomplete.close();
        giveAutocomplete.close();
        if (runSearch) { app.search.search(); }
    }

    /** Redraw the pills and open menus, and re-run the search, after the scope changed */
    function onScopeChanged(): void {
        const scope = searchScopeStore.get();
        lastOriginKey = getOriginKey();
        if (scope.buyBiome !== undefined || scope.payBiome !== undefined) { loadBiomes(); }
        renderPills();
        refreshMenus();
        if (!applyingSearchState) { app.search.search(); }
    }

    /**
     * The player's position or name changed, or Nearby's runtime loaded:
     * while Nearby is on, redraw its pill and the open menus, and re-run the
     * search when the origin moved (the tracker already throttles live positions)
     */
    function onPositionChanged(): void {
        const key = getOriginKey();
        const moved = key !== lastOriginKey;
        lastOriginKey = key;
        // Also when the runtime loaded: an open Nearby submenu gets its rows
        wantAutocomplete.refresh();
        if (!searchScopeStore.get().nearby) { return; }
        renderPills();
        // Before the first data load there is nothing to measure (and the loading message stays)
        if (moved && app.dataLoader.getAllTrades().length > 0) { app.search.search(); }
    }

    /**
     * Load the biome item rules (once, ADR-021), then redo the open menus, which
     * counted every biome as empty until now, and the search if a biome is in it.
     */
    function loadBiomes(): void {
        if (biomesRequested) { return; }
        biomesRequested = true;
        void loadBiomeRules().then(() => {
            refreshMenus();
            const { buyBiome, payBiome } = searchScopeStore.get();
            // Re-rendering the rows would drop the keyboard focus, so only when the results change
            if (buyBiome !== undefined || payBiome !== undefined) { app.search.search(); }
        });
    }

    /**
     * Draw the pill row. Its code loads on demand (ADR-021): the row stays
     * hidden until a scope narrows the results. A failed load is told and
     * tried again at the next change of the scope or the next menu opening.
     */
    function renderPills(): void {
        if (!scopePills && !isScopeActive(searchScopeStore.get())) { return; }
        useScopePills(({ createScopePills }) => {
            if (scopePills) {
                scopePills.render();
                return;
            }
            // Drawn on creation
            scopePills = createScopePills(getElement('scope-pills'), {
                getScope: () => searchScopeStore.get(),
                describeNearby: describeNearbyFilter,
                setScope: (scope) => { searchScopeStore.set(scope); },
                openMenu: openFieldMenu,
                focusField: (side) => { getElement(side === 'buy' ? SEARCH_WANT_ID : SEARCH_GIVE_ID).focus(); },
            });
        });
    }

    /** Redraw both open field menus, e.g. once rows they wait for have loaded */
    function refreshMenus(): void {
        wantAutocomplete.refresh();
        giveAutocomplete.refresh();
    }

    /**
     * The field menus' rows (field-menu.ts, ADR-021), once loaded; the first
     * call loads them and redraws the menus when they arrive
     * @returns The module, or undefined while it loads
     */
    function getFieldMenus(): FieldMenuModule | undefined {
        const module = fieldMenus.loaded();
        if (!module) { useFieldMenus(refreshMenus); }
        return module;
    }

    /** Start loading the menus, their rows and the pills, before anyone waits for them */
    function prefetchMenus(): void {
        searchMenus.load().then(refreshMenus).catch(() => { /* tried again when a menu opens */ });
        fieldMenus.load().then(refreshMenus).catch(() => { /* tried again when a menu opens */ });
        scopePillsModule.load().catch(() => { /* tried again at the next change of the scope */ });
    }

    /**
     * A field menu opened or closed: Back closes an open one (url-sync.ts)
     * @param open - Whether a menu is open now
     */
    function onMenuVisibilityChanged(open: boolean): void {
        if (!open) {
            urlSync.menuClosed();
            return;
        }
        urlSync.menuOpened();
        // The Nearby rows are one tap away now
        loadNearby();
        // Pills that failed to load for the scope get another try
        if (!scopePills) { renderPills(); }
    }

    /**
     * The Buying menu's rows that leave things out (ADR-042), once loaded;
     * the first call loads them and redraws the menu when they arrive
     * @returns The module, or undefined while it loads
     */
    function getExcludeMenu(): ReturnType<typeof excludeMenu.loaded> {
        const module = excludeMenu.loaded();
        if (!module) { useExcludeMenu(() => { wantAutocomplete.refresh(); }); }
        return module;
    }

    /**
     * Open a field's menu, or one of its submenus; a submenu waits for the lazy rows it is in to load
     * @param side - Buying or Paying
     * @param submenuId - Submenu to open, if any
     */
    function openFieldMenu(side: SearchSide, submenuId?: string): void {
        const autocomplete = side === 'buy' ? wantAutocomplete : giveAutocomplete;
        if (submenuId === undefined) {
            autocomplete.openMenu();
            return;
        }
        useFieldMenus(() => {
            if (submenuId !== EXCLUDE_SUBMENU_ID && submenuId !== HIDDEN_SUBMENU_ID) {
                autocomplete.openMenu(submenuId);
                return;
            }
            useExcludeMenu(() => { autocomplete.openMenu(submenuId); });
        });
    }

    /** Set up the field menus, scope pills and URL sync (must run before data loads) */
    function setupQuickSearch(): void {
        const wantInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
        const giveInput = getElement<HTMLInputElement>(SEARCH_GIVE_ID);

        const menuDeps: FieldMenuDeps = {
            getShopSuggestions,
            loadBiomes,
            getExcludeMenu,
            getNearbySubmenu,
            getTrades: () => app.dataLoader.getAllTrades(),
            getScope: () => searchScopeStore.get(),
            createSearchMatcher: part => app.search.createSearchMatcher(part),
            setLens: (side, lens) => { searchScopeStore.setLens(side, lens); },
            setBiome: (side, biome) => { searchScopeStore.setBiome(side, biome); },
            setShop: (shop) => { searchScopeStore.setShop(shop); },
            toggleFilter: (key) => { searchScopeStore.toggleFilter(key); },
            setPriceChange: (change) => { searchScopeStore.setPriceChange(change); },
            describeNearby: describeNearbyFilter,
            getTrend: (trade, window) => trendStore.forTrade(trade, window),
            getHistory: () => trendStore.history,
            removeLast: (side) => {
                const next = removeLastPill(searchScopeStore.get(), side);
                if (next) { searchScopeStore.set(next); }
                return next !== undefined;
            },
            toggleExcludedLens: (lens) => { searchScopeStore.toggleExcludedLens(lens); },
        };
        const fieldMenu = (side: SearchSide): ReturnType<typeof createLazyFieldMenu> => recentSearches.withRecent(createLazyFieldMenu(side, menuDeps, getFieldMenus));
        const attachMenu = (input: HTMLInputElement, kind: 'want' | 'give', side: SearchSide): Autocomplete => createLazyAutocomplete({
            input,
            getNames: () => getSuggestionNames(kind),
            menu: fieldMenu(side),
            loaded: searchMenus.loaded,
            use: useSearchMenus,
        });
        wantAutocomplete = attachMenu(wantInput, 'want', 'buy');
        giveAutocomplete = attachMenu(giveInput, 'give', 'pay');
        recentSearches.watch([wantInput, giveInput], getElement('results'));

        renderPills();
        searchScopeStore.onChange(onScopeChanged);
        setupHiddenShops(() => {
            wantAutocomplete.refresh();
            // Before the first data load there is nothing to search yet
            if (app.dataLoader.getAllTrades().length > 0) { app.search.search(); }
        });

        urlSync = createUrlSync({
            getState: () => ({ buy: wantInput.value, pay: giveInput.value, scope: searchScopeStore.get() }),
            applyState: applySearchState,
            closeMenus: () => {
                wantAutocomplete.close();
                giveAutocomplete.close();
            },
        });
        // After the URL's scope is in: loads Nearby when it is used
        setupNearby(app, onPositionChanged);
        // Not needed for the first render, but ready before the first menu opens
        prefetchMenus();
    }

    return {
        getSuggestionNames,
        showShopTrades,
        searchItem,
        hasItemTrades,
        loadBiomes,
        setup: setupQuickSearch,
        getAutocomplete: kind => kind === 'want' ? wantAutocomplete : giveAutocomplete,
        searched: (resultCount) => {
            urlSync.record();
            recentSearches.searched(resultCount);
        },
        showHiddenShops: () => { openFieldMenu('buy', HIDDEN_SUBMENU_ID); },
    };
}
