/**
 * What the field menus (field-menu.ts and its sections) need from the host
 * (app/quick-search-setup.ts). Types only, so the host can name them without
 * loading the menus' code (ADR-021).
 *
 * @module quick-search/field-menu-deps
 */

import type { PriceWindow, RowTrend } from '../history/price-trend.js';
import type { BiomeId } from '../search/biomes.js';
import type { LensId } from '../search/lenses.js';
import type { NearbyDescription, NearbyFilter } from '../search/nearby.js';
import type { PriceChange } from '../search/price-change.js';
import type { TrendHistory } from '../search/price-window-availability.js';
import type { QuickFilters, ScopePart, SearchScope, SearchSide } from '../search/scope.js';
import type { ShopFilter } from '../search/shop-filter.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import type { MenuEntry, Submenu } from './menu-model.js';

/** Whether the current search lists a trade, see SearchSortHandler.createSearchMatcher */
export type SearchMatcher = (trade: Trade) => FilterResult | undefined;

/** The rows that leave things out: exclude-menu.ts, loaded on demand */
export interface ExcludeMenuModule {
    readonly createExcludeMenu: (deps: FieldMenuDeps) => { readonly getEntries: () => readonly MenuEntry[] };
}

/** Dependencies from the host module */
export interface FieldMenuDeps {
    getTrades: () => readonly Trade[];
    getScope: () => SearchScope;
    /** The current search without one part (a field's lens or biome, or the shop filter), to count what picking it would show */
    createSearchMatcher: (leaveOut: ScopePart) => SearchMatcher;
    setLens: (side: SearchSide, lens: LensId | undefined) => void;
    setBiome: (side: SearchSide, biome: BiomeId | undefined) => void;
    /** Make sure the biome item rules load; the host refreshes the menus once they do */
    loadBiomes: () => void;
    setShop: (shop: ShopFilter | undefined) => void;
    toggleFilter: (key: keyof QuickFilters) => void;
    setPriceChange: (change: PriceChange | undefined) => void;
    /** The Nearby submenu once its code has loaded (it starts loading on the first call); the host refreshes the menus then */
    getNearbySubmenu: () => Submenu | undefined;
    /** Pill text and tooltip of the Nearby filter, for its row */
    describeNearby: (nearby: NearbyFilter) => NearbyDescription;
    /** A trade's price trend over a window (the trend store), for the price change counts */
    getTrend: (trade: Trade, window: PriceWindow) => RowTrend | undefined;
    /** How long the price history is, once the trends have loaded (the trend store), for the price change windows */
    getHistory: () => TrendHistory | undefined;
    /** Remove the last pill of a field; true if one was removed */
    removeLast: (side: SearchSide) => boolean;
    /** Leave a lens out of Buying, or stop leaving it out */
    toggleExcludedLens: (lens: LensId) => void;
    /** The rows that leave things out, once loaded (the host loads them and refreshes the menus) */
    getExcludeMenu: () => ExcludeMenuModule | undefined;
}
