/**
 * Recent searches: the searches a player made, newest first, offered at the
 * top of the search field menus. A search is kept as its URL query (the
 * Buying and Paying terms and the scope, see url-sync.ts), so restoring one
 * reads it like a shared link. Only searches that were made count (a pick,
 * Enter, a click in the results or a settled search, see
 * quick-search/recent-menu.ts); here are the pure rules for keeping them.
 *
 * @module search/recent-searches
 */

import { findBiome } from './biomes.js';
import { findLens } from './lenses.js';
import { formatRadius } from './nearby.js';
import { priceChangePillLabel } from './price-change.js';
import { buildSearchHref, readSearchTerms } from './query.js';
import { buildScopeHref, getExcludedLensLabels, isScopeActive, readScope, type SearchScope, type SearchSide, TRADE_FILTERS } from './scope.js';
import { ADMIN_SHOPS_LABEL, isAdminFilter, type ShopFilter } from './shop-filter.js';

/** Recent searches at the top of the search field menus */
export const RECENT_SEARCHES = {
    /** Searches kept and offered */
    MAX_ENTRIES: 5,
    /** A search with results left unchanged this long counts as made, without a pick or a click */
    SETTLE_MS: 4000,
    /** A search that only adds letters to the newest entry this soon after it replaces it ("ely" → "elytra") */
    REFINE_WINDOW_MS: 30_000,
} as const;

/** The terms and scope of a search */
export interface SearchState {
    readonly buy: string;
    readonly pay: string;
    readonly scope: SearchScope;
}

/** A search that was made */
export interface RecentSearch {
    /** URL query of the search, e.g. "buy=elytra&owner=ValeriaShares" */
    readonly query: string;
    /** When it was last made (ms) */
    readonly at: number;
}

/** How a recent search is shown and read out */
export interface RecentSearchText {
    /** Short pill text, e.g. "elytra ← diamond · by ValeriaShares" */
    readonly label: string;
    /** In words, e.g. "buying elytra, paying diamond, by ValeriaShares" */
    readonly spoken: string;
}

/** Any URL will do: only its query is kept */
const BASE_URL = 'https://recent.invalid/';

/**
 * The URL query of a search: the same parameters as the address bar
 * @param state - Terms and scope
 * @returns Query without the "?", e.g. "buy=elytra&pay=diamond"
 */
export function toRecentQuery(state: SearchState): string {
    return new URL(buildScopeHref(buildSearchHref(BASE_URL, state.buy, state.pay), state.scope)).search.slice(1);
}

/**
 * The search a recent query stands for
 * @param query - Query from {@link toRecentQuery}
 * @returns Terms and scope; unknown parts are left out, like in a link
 */
export function readRecentQuery(query: string): SearchState {
    const search = `?${query}`;
    return { ...readSearchTerms(search), scope: readScope(search) };
}

/**
 * Whether a search shows everything: nothing typed and no pill
 * @param state - Terms and scope
 * @returns True for nothing worth keeping
 */
export function isEmptySearch(state: SearchState): boolean {
    return !state.buy.trim() && !state.pay.trim() && !isScopeActive(state.scope);
}

function sameKey(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}

/**
 * Whether a search only adds letters to an earlier one in the same scope
 * ("ely" → "elytra"): the earlier one was a step on the way
 * @param previous - Earlier search
 * @param next - New search
 * @returns True when the new search continues the earlier one
 */
function isRefinement(previous: SearchState, next: SearchState): boolean {
    const scopeOnly = (state: SearchState): string => toRecentQuery({ buy: '', pay: '', scope: state.scope });
    if (scopeOnly(previous) !== scopeOnly(next)) { return false; }
    const sides = (['buy', 'pay'] as const).map(side => ({
        before: previous[side].trim().toLowerCase(),
        after: next[side].trim().toLowerCase(),
    }));
    return sides.every(({ before, after }) => after.startsWith(before))
        && sides.some(({ before, after }) => before !== '' && after !== before);
}

/**
 * Add a search that was made: it goes to the front, an equal one (letter
 * case aside) moves there instead of repeating, and a search that only adds
 * letters to the newest entry soon after replaces it. Empty searches are not
 * kept and the list is capped.
 * @param list - Recent searches, newest first
 * @param state - The search that was made
 * @param now - Current time (ms)
 * @returns The new list; the same list when nothing changed
 *
 * @example
 * addRecentSearch([{ query: 'buy=ely', at: 0 }], { buy: 'elytra', pay: '', scope: EMPTY_SCOPE }, 5000)
 * // [{ query: 'buy=elytra', at: 5000 }]
 */
export function addRecentSearch(list: readonly RecentSearch[], state: SearchState, now: number): readonly RecentSearch[] {
    if (isEmptySearch(state)) { return list; }
    const query = toRecentQuery(state);
    const [newest] = list;
    if (newest && sameKey(newest.query, query)) { return list; }
    const others = list.filter(entry => !sameKey(entry.query, query));
    const refines = newest !== undefined && others[0] === newest
        && now - newest.at < RECENT_SEARCHES.REFINE_WINDOW_MS
        && isRefinement(readRecentQuery(newest.query), state);
    return [{ query, at: now }, ...(refines ? others.slice(1) : others)].slice(0, RECENT_SEARCHES.MAX_ENTRIES);
}

/**
 * Forget one recent search
 * @param list - Recent searches
 * @param query - Query of the one to forget
 * @returns The list without it
 */
export function removeRecentSearch(list: readonly RecentSearch[], query: string): readonly RecentSearch[] {
    return list.filter(entry => entry.query !== query);
}

/**
 * The term, category and biome of one field
 * @param state - Terms and scope
 * @param side - Buying or Paying
 * @returns Parts in pill order, e.g. ["sword", "Weapons", "from Jungle", "not Map Art"]
 */
function sideParts(state: SearchState, side: SearchSide): readonly string[] {
    const { scope } = state;
    const lens = findLens(side === 'buy' ? scope.buyLens : scope.payLens);
    const biome = findBiome(side === 'buy' ? scope.buyBiome : scope.payBiome);
    const excluded = side === 'buy' ? getExcludedLensLabels(scope).map(label => `not ${label}`) : [];
    return [state[side].trim(), lens?.label ?? '', biome ? `from ${biome.label}` : '', ...excluded].filter(Boolean);
}

/**
 * The shop filter as its pill reads
 * @param shop - Shop filter
 * @returns E.g. "by ValeriaShares", "at Val Mart" or "Admin shops"
 */
function sellerLabel(shop: ShopFilter): string {
    if (isAdminFilter(shop) && shop.shop === undefined) { return ADMIN_SHOPS_LABEL; }
    return shop.shop ? `at ${shop.shop}` : `by ${shop.owner}`;
}

/**
 * The picture, the shop filter, Nearby, trade filters and price change, as their pills read
 * @param scope - Search scope
 * @returns Parts in pill order, e.g. ["by ValeriaShares", "within 1k of me", "Best per item"]
 */
function scopeParts(scope: SearchScope): readonly string[] {
    const { picture, shop, nearby, filters, priceChange } = scope;
    return [
        picture ? `picture ${picture.name}` : '',
        shop ? sellerLabel(shop) : '',
        nearby ? `within ${formatRadius(nearby.radius)} of ${nearby.origin}` : '',
        ...TRADE_FILTERS.filter(spec => filters[spec.key]).map(spec => spec.label),
        priceChange ? priceChangePillLabel(priceChange) : '',
    ].filter(Boolean);
}

/**
 * How a recent search is shown: Buying ← Paying, then the shop and filters
 * @param state - Terms and scope
 * @returns Pill text and the same in words
 *
 * @example
 * describeRecentSearch({ buy: 'elytra', pay: 'diamond', scope: EMPTY_SCOPE }).label // "elytra ← diamond"
 */
export function describeRecentSearch(state: SearchState): RecentSearchText {
    const buying = sideParts(state, 'buy').join(' · ');
    const paying = sideParts(state, 'pay').join(' · ');
    const rest = scopeParts(state.scope);
    const head = paying ? [buying, `← ${paying}`].filter(Boolean).join(' ') : buying;
    return {
        label: [head, ...rest].filter(Boolean).join(' · '),
        spoken: [buying ? `buying ${buying}` : '', paying ? `paying ${paying}` : '', ...rest].filter(Boolean).join(', '),
    };
}
