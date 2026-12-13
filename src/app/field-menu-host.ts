/**
 * What the field menus' rows (quick-search/field-menu.ts) get from the page:
 * the trades, the search, the scope they change and the lazy parts they wait for.
 *
 * @module app/field-menu-host
 */

import type { ExcludeMenuModule, FieldMenuDeps } from '../quick-search/field-menu-deps.js';
import { removeLastPill } from '../search/scope.js';
import type { ShopSuggestion } from '../search/shop-filter.js';
import { searchScopeStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import type { App } from './app.js';
import { describeNearbyFilter, getNearbySubmenu } from './nearby-setup.js';

/** The quick search's parts the rows use */
export interface FieldMenuHostParts {
    readonly getShopSuggestions: () => readonly ShopSuggestion[];
    readonly loadBiomes: () => void;
    readonly getExcludeMenu: () => ExcludeMenuModule | undefined;
}

/**
 * Create what the field menus' rows need from the page
 * @param app - The app's handlers
 * @param parts - The quick search's suggestions, biome rules and Exclude rows
 * @returns The rows' dependencies
 */
export function createFieldMenuHost(app: App, parts: FieldMenuHostParts): FieldMenuDeps {
    return {
        ...parts,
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
}
