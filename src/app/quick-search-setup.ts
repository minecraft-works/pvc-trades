/**
 * Quick search: the field menus (with the recent searches), scope pills, URL
 * sync and the suggestion lists they draw from (cached per trade list).
 *
 * @module app/quick-search-setup
 */

import { createLazyFieldMenu } from '../quick-search/lazy-field-menu.js';
import { HIDDEN_SUBMENU_ID } from '../quick-search/submenu-ids.js';
import type { UrlSearchState, UrlSync } from '../quick-search/url-sync.js';
import { createUrlSync } from '../quick-search/url-sync.js';
import { updateClearButtonVisibility } from '../search/index.js';
import { EMPTY_SCOPE, type PictureFilter, type SearchScope, type SearchSide } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { App, QuickSearch } from './app.js';
import { CLEAR_SEARCH_GIVE_ID, CLEAR_SEARCH_WANT_ID, getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { createFieldMenuHost } from './field-menu-host.js';
import { setupHiddenShops } from './hidden-shops-setup.js';
import { createItemSearch } from './item-search.js';
import { loadNearby, setupNearby } from './nearby-setup.js';
import { createQuickSearchChunks } from './quick-search-chunks.js';
import { createRecentSearches } from './recent-searches-setup.js';
import { createPillRow } from './scope-pill-row.js';
import { createScopeReactions } from './scope-reactions.js';
import type { SearchField, SearchFieldMenus } from './search-field-menus.js';
import { createSearchFieldMenus } from './search-field-menus.js';
import { suggestedNames } from './search-suggestions.js';

/**
 * The search fields
 * @returns Buying and Paying
 */
function getFields(): { want: HTMLInputElement; give: HTMLInputElement } {
    return { want: getElement<HTMLInputElement>(SEARCH_WANT_ID), give: getElement<HTMLInputElement>(SEARCH_GIVE_ID) };
}

/**
 * The search in the fields now
 * @returns Buying and Paying terms and the scope
 */
function readSearchState(): UrlSearchState {
    const { want, give } = getFields();
    return { buy: want.value, pay: give.value, scope: searchScopeStore.get() };
}

/**
 * Put search terms and the search scope into the search UI and close the
 * fields' menus. The terms go in first: the scope's change redraws the open
 * menus from them.
 * @param state - Buying/Paying terms and scope
 * @param menus - The fields' menus
 * @param setScope - Sets the scope without the search its change runs
 */
function fillSearch(state: UrlSearchState, menus: SearchFieldMenus, setScope: (scope: UrlSearchState['scope']) => void): void {
    const { want, give } = getFields();
    want.value = state.buy;
    give.value = state.pay;
    setScope(state.scope);
    updateClearButtonVisibility(want, CLEAR_SEARCH_WANT_ID);
    updateClearButtonVisibility(give, CLEAR_SEARCH_GIVE_ID);
    menus.close();
}

/**
 * The search of one map art picture's trades, whatever their item is called: only the filters stay
 * @param picture - The picture
 * @returns The scope
 */
function pictureScope(picture: PictureFilter): SearchScope {
    return { ...EMPTY_SCOPE, filters: searchScopeStore.get().filters, picture };
}

/**
 * Create the quick search
 * @param app - The app's handlers
 * @returns The quick search; call `setup()` once the DOM is ready
 */
export function createQuickSearch(app: App): QuickSearch {
    let urlSync: UrlSync;
    const chunks = createQuickSearchChunks(onMenuVisibilityChanged);
    const menus = createSearchFieldMenus(chunks);
    const pills = createPillRow(chunks.useScopePills, menus.open);
    const reactions = createScopeReactions({ app, menus, renderPills: pills.render });
    const recentSearches = createRecentSearches({
        getState: readSearchState,
        restore: (state) => { applySearchState(state, true); },
        refreshMenus: menus.refresh,
    });

    /**
     * Put search terms and the search scope into the search UI, e.g. from the URL
     * @param state - Buying/Paying terms and scope
     * @param runSearch - Whether to re-run the search
     */
    function applySearchState(state: UrlSearchState, runSearch: boolean): void {
        fillSearch(state, menus, reactions.setWithoutSearch);
        if (runSearch) { app.search.search(); }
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
        if (!pills.isDrawn()) { pills.render(); }
    }

    /** Set up the field menus, scope pills and URL sync (must run before data loads) */
    function setupQuickSearch(): void {
        const { want, give } = getFields();
        const menuDeps = createFieldMenuHost(app, { loadBiomes: reactions.loadBiomes, getExcludeMenu: menus.getExcludeMenu });
        const field = (side: SearchSide, input: HTMLInputElement, kind: 'want' | 'give'): SearchField => ({
            input,
            getNames: () => suggestedNames(app.dataLoader.getAllTrades())[kind],
            menu: recentSearches.withRecent(createLazyFieldMenu(side, menuDeps, menus.getFieldMenus)),
        });
        menus.attach({ buy: field('buy', want, 'want'), pay: field('pay', give, 'give') });
        recentSearches.watch([want, give], getElement('results'));

        pills.render();
        searchScopeStore.onChange(reactions.onScopeChanged);
        setupHiddenShops(() => {
            // Search first: the menu's counts then reuse its matches, made with the hidden shops as they are now
            // (before the first data load there is nothing to search yet)
            if (app.dataLoader.getAllTrades().length > 0) { app.search.search(); }
            menus.get('buy').refresh();
        });

        urlSync = createUrlSync({ getState: readSearchState, applyState: applySearchState, closeMenus: menus.close });
        // After the URL's scope is in: loads Nearby when it is used
        setupNearby(app, reactions.onPositionChanged);
        // Not needed for the first render, but ready before the first menu opens
        chunks.prefetch(menus.refresh);
    }

    const itemSearch = createItemSearch(app, applySearchState);
    /**
     * Show the Trades view with a search from another view: the view's entry
     * takes the search too, so one Back returns to the view and the search before
     * @param run - Puts the search in
     */
    const inTradesView = (run: () => void): void => {
        if (app.views.current() === 'trades') {
            urlSync.startStep();
        } else {
            app.views.show('trades');
            urlSync.joinTopEntry();
        }
        run();
    };
    return {
        ...itemSearch,
        // A search made by a click is a step of its own, even right after typing
        searchItem: (side, name) => {
            urlSync.startStep();
            itemSearch.searchItem(side, name);
        },
        showShopTrades: (filter) => { inTradesView(() => { itemSearch.showShopTrades(filter); }); },
        showItemTrades: (side, name) => { inTradesView(() => { itemSearch.searchItem(side, name); }); },
        showPictureTrades: (picture) => { inTradesView(() => { applySearchState({ buy: '', pay: '', scope: pictureScope(picture) }, true); }); },
        getSuggestionNames: kind => suggestedNames(app.dataLoader.getAllTrades())[kind],
        loadBiomes: reactions.loadBiomes,
        setup: setupQuickSearch,
        getAutocomplete: kind => menus.get(kind === 'want' ? 'buy' : 'pay'),
        searched: (resultCount) => {
            urlSync.record();
            recentSearches.searched(resultCount);
        },
        showHiddenShops: () => { menus.open('buy', HIDDEN_SUBMENU_ID); },
    };
}
