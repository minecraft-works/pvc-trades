/**
 * Search scope: everything that narrows the results besides the typed text.
 * WHAT (a lens and a biome per side, and categories left out of Buying), WHO
 * (a shop or owner), WHICH (one map art picture, ADR-058), WHERE (shops near\n * spawn or the player, ADR-043) and HOW
 * (trade filters such as "Best per item", and the price change). Pure helpers
 * for the filter catalogue and URL state.
 *
 * See ADR-023.
 *
 * @module search/scope
 */

import { QUICK_SEARCH } from '../constants/thresholds.js';
import type { Trade } from '../types.js';
import { type BiomeId, findBiome, paysWithBiome, receivesFromBiome } from './biomes.js';
import { findLens, type Lens, type LensId, paysWithLens, receivesFromLens } from './lenses.js';
import { type NearbyFilter, readNearbyValue, toNearbyValue } from './nearby.js';
import { type PriceChange, readPriceChangeValue, toPriceChangeValue } from './price-change.js';
import { buildShopFilterHref, readShopFilter, type ShopFilter } from './shop-filter.js';

/** Quick-bar toggles applied on top of the text search */
export interface QuickFilters {
    /** Only trades at least 75% below market */
    readonly dealsOnly: boolean;
    /** Only the cheapest offer for each item */
    readonly bestPerItem: boolean;
    /** Only trades that buy or sell a filled shulker box */
    readonly shulkersOnly: boolean;
    /** Only the new trades: those that appeared in the last 24 hours (ADR-034) */
    readonly newOnly: boolean;
}

/**
 * One map art picture: the trades that sell it, whatever their item's name
 * (map-art/map-art-rows.ts tells which do, once the map art index is in)
 */
export interface PictureFilter {
    /** The picture's hash, or a larger picture's key */
    readonly key: string;
    /** Its name, for the pill */
    readonly name: string;
}

/** Search field a scope option belongs to: Buying (received) or Paying (cost) */
export type SearchSide = 'buy' | 'pay';

/**
 * A part of the scope a count can leave out: a field's lens or biome, the
 * excluded lenses, the Buying lens with them (`buyLenses`), the shop filter,
 * Nearby or the price change filter
 */
export type ScopePart = SearchSide | 'buyBiome' | 'payBiome' | 'excludedLenses' | 'buyLenses' | 'shop' | 'nearby' | 'priceChange';

/** Everything besides the typed text that narrows the results */
export interface SearchScope {
    /** Lens on the received item */
    readonly buyLens: LensId | undefined;
    /** Lens on the cost items */
    readonly payLens: LensId | undefined;
    /** Biome the received item comes from */
    readonly buyBiome: BiomeId | undefined;
    /** Biome the cost items come from */
    readonly payBiome: BiomeId | undefined;
    /** Lenses whose received items are left out ("not Map Art"), in the order they were picked */
    readonly excludedLenses: readonly LensId[];
    /** Shop or owner the results are limited to */
    readonly shop: ShopFilter | undefined;
    /** Only shops within a radius of spawn or the player (search/nearby.ts) */
    readonly nearby: NearbyFilter | undefined;
    /** Only the trades that sell one map art picture (its tag on the Art view) */
    readonly picture: PictureFilter | undefined;
    /** Trade filters */
    readonly filters: QuickFilters;
    /** Only trades whose pair's price moved this way over this window (search/price-change.ts) */
    readonly priceChange: PriceChange | undefined;
}

/**
 * A trade filter in the Buying menu and pill row. Filters, like the shop
 * filter, apply to the whole trade, so only the Buying field (the main
 * entry point) offers them; the Paying menu only offers lenses.
 */
export interface TradeFilterSpec {
    readonly key: keyof QuickFilters;
    /** Value in the URL `filters` list */
    readonly param: string;
    /** Pill text */
    readonly label: string;
    /** Menu text, when it needs more words than the pill */
    readonly menuLabel: string;
    readonly title: string;
}

const DEALS_PERCENT = Math.abs(QUICK_SEARCH.DEALS_ONLY_MAX_PERCENT);

/** The trade filters, in Alt+1…4 order */
export const TRADE_FILTERS: readonly TradeFilterSpec[] = [
    {
        key: 'dealsOnly', param: 'deals', label: `Deals ≤ −${DEALS_PERCENT}%`, menuLabel: `Deals ≤ −${DEALS_PERCENT}%`,
        title: `Only trades at least ${DEALS_PERCENT}% below market`,
    },
    {
        key: 'bestPerItem', param: 'best', label: 'Best per item', menuLabel: 'Best per item',
        title: 'Only the cheapest offer for each item',
    },
    {
        key: 'shulkersOnly', param: 'shulkers', label: 'Shulkers', menuLabel: 'Shulker boxes',
        title: 'Only trades that buy or sell a filled shulker box',
    },
    {
        key: 'newOnly', param: 'new', label: 'New (24 h)', menuLabel: 'New in the last 24 hours',
        title: 'Trades that appeared in the last 24 hours',
    },
];

/** No filters on */
export const NO_FILTERS: QuickFilters = { dealsOnly: false, bestPerItem: false, shulkersOnly: false, newOnly: false };

/** Nothing narrows the results */
export const EMPTY_SCOPE: SearchScope = {
    buyLens: undefined, payLens: undefined, buyBiome: undefined, payBiome: undefined, excludedLenses: [], shop: undefined, picture: undefined, nearby: undefined, filters: NO_FILTERS, priceChange: undefined,
};

const LENS_PARAM: Readonly<Record<SearchSide, string>> = { buy: 'lens', pay: 'paylens' };
const BIOME_PARAM: Readonly<Record<SearchSide, string>> = { buy: 'biome', pay: 'paybiome' };
const EXCLUDED_LENSES_PARAM = 'notlens';
const FILTERS_PARAM = 'filters';
const PRICE_CHANGE_PARAM = 'change';
const NEARBY_PARAM = 'near';
const PICTURE_PARAM = 'art';
const PICTURE_NAME_PARAM = 'artname';

/**
 * The biome of one side of the scope.
 * @param scope - Search scope
 * @param side - Buying or Paying
 * @returns Biome ID, if any
 */
export function getScopeBiome(scope: SearchScope, side: SearchSide): BiomeId | undefined {
    return side === 'buy' ? scope.buyBiome : scope.payBiome;
}

/**
 * Whether anything besides the typed text narrows the results.
 * @param scope - Search scope
 * @returns True if a lens, biome, shop or filter is set
 */
export function isScopeActive(scope: SearchScope): boolean {
    return scope.buyLens !== undefined || scope.payLens !== undefined
        || scope.buyBiome !== undefined || scope.payBiome !== undefined || scope.excludedLenses.length > 0 || scope.shop !== undefined
        || scope.picture !== undefined
        || scope.nearby !== undefined
        || scope.priceChange !== undefined || Object.values(scope.filters).some(Boolean);
}

/**
 * Whether a part of the scope narrows the results: leaving out a part that
 * doesn't changes nothing, so a count without it is the search itself
 * @param scope - Search scope
 * @param part - The lens or biome of a field, the excluded lenses, the shop, Nearby or price change filter
 * @returns True when it is set
 */
export function isScopePartSet(scope: SearchScope, part: ScopePart): boolean {
    switch (part) {
        case 'buy': { return scope.buyLens !== undefined; }
        case 'pay': { return scope.payLens !== undefined; }
        case 'buyBiome': { return scope.buyBiome !== undefined; }
        case 'payBiome': { return scope.payBiome !== undefined; }
        case 'excludedLenses': { return scope.excludedLenses.length > 0; }
        case 'buyLenses': { return scope.buyLens !== undefined || scope.excludedLenses.length > 0; }
        case 'shop': { return scope.shop !== undefined; }
        case 'nearby': { return scope.nearby !== undefined; }
        case 'priceChange': { return scope.priceChange !== undefined; }
    }
}

/**
 * A check whether a trade is inside the scope's lenses and biomes (WHAT),
 * optionally leaving one of them out, e.g. to count what each lens would show.
 * @param scope - Search scope
 * @param leaveOut - Lens, biome or the excluded lenses to ignore; the shop part is not checked here
 * @returns True for a trade every active lens and biome keeps and no excluded lens takes
 *
 * @example
 * const isInside = createItemScopeMatcher({ ...EMPTY_SCOPE, buyLens: 'food', buyBiome: 'ocean' });
 * isInside(codForEmeralds) // true: fish is food from the ocean
 */
export function createItemScopeMatcher(scope: SearchScope, leaveOut?: ScopePart): (trade: Trade) => boolean {
    const buyLens = leaveOut === 'buy' || leaveOut === 'buyLenses' ? undefined : findLens(scope.buyLens);
    const payLens = leaveOut === 'pay' ? undefined : findLens(scope.payLens);
    const buyBiome = leaveOut === 'buyBiome' ? undefined : findBiome(scope.buyBiome);
    const payBiome = leaveOut === 'payBiome' ? undefined : findBiome(scope.payBiome);
    const excluded = leaveOut === 'excludedLenses' || leaveOut === 'buyLenses' ? [] : findLenses(scope.excludedLenses);
    return trade => (!buyLens || receivesFromLens(trade, buyLens))
        && (!payLens || paysWithLens(trade, payLens))
        && (!buyBiome || receivesFromBiome(trade, buyBiome))
        && (!payBiome || paysWithBiome(trade, payBiome))
        && !excluded.some(lens => receivesFromLens(trade, lens));
}

/**
 * Names of the scope's active lenses and biomes, e.g. for "4 trades outside Food and Ocean".
 * @param scope - Search scope
 * @returns Labels in pill order
 */
export function getItemScopeLabels(scope: SearchScope): readonly string[] {
    return [findLens(scope.buyLens), findBiome(scope.buyBiome), findLens(scope.payLens), findBiome(scope.payBiome)]
        .filter(option => option !== undefined)
        .map(option => option.label);
}

/**
 * The lenses of a list of IDs, skipping unknown ones
 * @param ids - Lens IDs
 * @returns Lenses, in list order
 */
export function findLenses(ids: readonly string[]): readonly Lens[] {
    return ids.map(id => findLens(id)).filter(lens => lens !== undefined);
}

/**
 * Names of the scope's excluded lenses, e.g. for "4 matching trades in Map Art".
 * @param scope - Search scope
 * @returns Labels in pill order
 */
export function getExcludedLensLabels(scope: SearchScope): readonly string[] {
    return findLenses(scope.excludedLenses).map(lens => lens.label);
}

/**
 * The scope with a lens excluded, or no longer excluded. Excluding the lens
 * Buying is limited to clears that lens: the two would show nothing.
 * @param scope - Search scope
 * @param lens - Lens to flip
 * @returns The new scope
 */
export function toggleExcludedLens(scope: SearchScope, lens: LensId): SearchScope {
    if (scope.excludedLenses.includes(lens)) {
        return { ...scope, excludedLenses: scope.excludedLenses.filter(id => id !== lens) };
    }
    return { ...scope, buyLens: scope.buyLens === lens ? undefined : scope.buyLens, excludedLenses: [...scope.excludedLenses, lens] };
}

/**
 * Read the scope from a URL query string.
 *
 * @param search - `location.search`, e.g. "?lens=redstone&biome=jungle&notlens=mapart&owner=Val&near=me-1000&filters=best,new&change=drop-24h"
 * @returns The scope; unknown lenses, biomes, filters, radii and price changes are ignored
 */
export function readScope(search: string): SearchScope {
    const parameters = new URLSearchParams(search);
    const filterNames = new Set(readList(parameters.get(FILTERS_PARAM)));
    let filters = NO_FILTERS;
    for (const spec of TRADE_FILTERS) {
        if (filterNames.has(spec.param)) { filters = { ...filters, [spec.key]: true }; }
    }
    return {
        filters,
        buyLens: findLens(parameters.get(LENS_PARAM.buy) ?? undefined)?.id,
        payLens: findLens(parameters.get(LENS_PARAM.pay) ?? undefined)?.id,
        buyBiome: findBiome(parameters.get(BIOME_PARAM.buy) ?? undefined)?.id,
        payBiome: findBiome(parameters.get(BIOME_PARAM.pay) ?? undefined)?.id,
        excludedLenses: [...new Set(findLenses(readList(parameters.get(EXCLUDED_LENSES_PARAM))).map(lens => lens.id))],
        shop: readShopFilter(search),
        picture: readPicture(parameters),
        nearby: readNearbyValue(parameters.get(NEARBY_PARAM)),
        priceChange: readPriceChangeValue(parameters.get(PRICE_CHANGE_PARAM)),
    };
}

/**
 * The picture filter of a URL
 * @param parameters - Its query
 * @returns The picture, named "Map art" when the address has no name; undefined without one
 */
function readPicture(parameters: Readonly<URLSearchParams>): PictureFilter | undefined {
    const key = parameters.get(PICTURE_PARAM)?.trim();
    const name = parameters.get(PICTURE_NAME_PARAM)?.trim();
    if (!key) { return undefined; }
    if (!name) { return { key, name: 'Map art' }; }
    return { key, name };
}

/**
 * The parts of a comma-separated URL value
 * @param value - Parameter value, e.g. "best,new"
 * @returns Trimmed lowercase parts
 */
function readList(value: string | null): readonly string[] {
    return (value ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean);
}

/**
 * Build a URL with the scope, keeping all other parts. Unset parts are removed.
 *
 * @param href - Current URL
 * @param scope - Search scope
 * @returns Updated URL string
 */
export function buildScopeHref(href: string, scope: SearchScope): string {
    const url = new URL(buildShopFilterHref(href, scope.shop));
    const parameters: readonly (readonly [string, string | undefined])[] = [
        [LENS_PARAM.buy, scope.buyLens], [LENS_PARAM.pay, scope.payLens],
        [BIOME_PARAM.buy, scope.buyBiome], [BIOME_PARAM.pay, scope.payBiome],
        [NEARBY_PARAM, scope.nearby && toNearbyValue(scope.nearby)],
        [PRICE_CHANGE_PARAM, scope.priceChange && toPriceChangeValue(scope.priceChange)],
        [EXCLUDED_LENSES_PARAM, scope.excludedLenses.join(',')],
        [PICTURE_PARAM, scope.picture?.key],
        [PICTURE_NAME_PARAM, scope.picture?.name],
    ];
    for (const [key, value] of parameters) {
        if (value) {
            url.searchParams.set(key, value);
        } else {
            url.searchParams.delete(key);
        }
    }
    const filterNames = TRADE_FILTERS.filter(spec => scope.filters[spec.key]).map(spec => spec.param);
    if (filterNames.length > 0) {
        url.searchParams.set(FILTERS_PARAM, filterNames.join(','));
    } else {
        url.searchParams.delete(FILTERS_PARAM);
    }
    return url.href;
}

/**
 * The scope without the last pill a field's Backspace removes: in Buying the
 * last pill of the row (the price change, the trade filters, Nearby, then the
 * shop, the picture, then the excluded lenses from the last, then the Buying biome and
 * lens); in Paying the Paying biome, then the Paying lens.
 *
 * @param scope - Search scope
 * @param side - Field where Backspace was pressed
 * @returns The scope without that pill, or undefined if the field has none
 */
export function removeLastPill(scope: SearchScope, side: SearchSide): SearchScope | undefined {
    if (side === 'pay') {
        if (scope.payBiome) { return { ...scope, payBiome: undefined }; }
        return scope.payLens === undefined ? undefined : { ...scope, payLens: undefined };
    }
    if (scope.priceChange) { return { ...scope, priceChange: undefined }; }
    const lastFilter = TRADE_FILTERS.findLast(spec => scope.filters[spec.key]);
    if (lastFilter) { return { ...scope, filters: { ...scope.filters, [lastFilter.key]: false } }; }
    if (scope.nearby) { return { ...scope, nearby: undefined }; }
    if (scope.shop) { return { ...scope, shop: undefined }; }
    if (scope.picture) { return { ...scope, picture: undefined }; }
    if (scope.excludedLenses.length > 0) { return { ...scope, excludedLenses: scope.excludedLenses.slice(0, -1) }; }
    if (scope.buyBiome) { return { ...scope, buyBiome: undefined }; }
    if (scope.buyLens) { return { ...scope, buyLens: undefined }; }
    return undefined;
}
