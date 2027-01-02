/**
 * The sellers under "Browse by" in the Buying menu: the pinned Admin shops
 * row (the server's own shops as one group, ADR-024), shops and owners whose
 * name matches the typed text, and the *Shops & owners ›* list of all of
 * them. Their counts follow the current search, like the category counts.
 *
 * @module quick-search/shop-menu
 */

import { ADMIN_SHOPS_FILTER, ADMIN_SHOPS_LABEL, formatShopFilter, isAdminFilter, isAdminShop, type ShopFilter } from '../search/shop-filter.js';
import { createShopSuggestionSource, rankShopSuggestions, type ShopSuggestion } from '../search/shop-suggestions.js';
import type { Trade } from '../types.js';
import type { FieldMenuDeps, SearchMatcher } from './field-menu-deps.js';
import { plural } from './menu-format.js';
import type { ActionSuggestion, MenuEntry, Submenu } from './menu-model.js';
import { SHOP_SUBMENU_ID } from './submenu-ids.js';

/** Shops and owners whose name matches the typed text, listed under "Browse by" */
const MAX_TYPED_SHOPS = 3;

/** What the sellers under "Browse by" would show with the current search */
interface SellerCounts {
    /** Owners with at least one result */
    readonly owners: number;
    /** Admin shop locations with at least one result */
    readonly adminShops: number;
    /** Results in admin shops (items with Best per item) */
    readonly adminResults: number;
}

/** The seller rows of the Buying menu */
interface ShopMenu {
    /**
     * Admin shops, the shops named by the typed text and the Shops & owners row
     * @param typed - Text typed in the field
     */
    readonly getEntries: (typed: string) => readonly MenuEntry[];
}

function shopKey(shop: ShopFilter | undefined): string {
    return shop ? `${shop.owner.toLowerCase()}\u0000${shop.shop?.toLowerCase() ?? ''}` : '';
}

function isSameShop(a: ShopFilter | undefined, b: ShopFilter): boolean {
    return a !== undefined && shopKey(a) === shopKey(b);
}

/**
 * Sort order for shops and owners: most trades first, then by name
 * @param a - First suggestion
 * @param b - Second suggestion
 * @returns Negative when a comes first
 */
function byTrades(a: ShopSuggestion, b: ShopSuggestion): number {
    return b.trades - a.trades || a.label.localeCompare(b.label);
}

/**
 * How many results the sellers under "Browse by" would show with the current
 * search (shop filter left out): owners with results, and the admin shops.
 * Best per item counts items, like the lens counts.
 * @param options - What to count
 * @param options.trades - All trades
 * @param options.match - The current search without the shop filter
 * @param options.perItem - Whether Best per item is on
 * @returns Seller counts
 */
function countSellers(options: { trades: readonly Trade[]; match: SearchMatcher; perItem: boolean }): SellerCounts {
    const { trades, match, perItem } = options;
    const owners = new Set<string>();
    const adminLocations = new Set<string>();
    const adminResults = new Set<string>();
    for (const [index, trade] of trades.entries()) {
        const result = match(trade);
        if (result && trade.shopOwner) { owners.add(trade.shopOwner.toLowerCase()); }
        if (result && isAdminShop(trade)) {
            adminLocations.add(`${trade.x},${trade.y},${trade.z},${trade.world}`);
            adminResults.add(perItem ? result.displayName.toLowerCase() : String(index));
        }
    }
    return { owners: owners.size, adminShops: adminLocations.size, adminResults: adminResults.size };
}

/**
 * Build the seller rows of the Buying menu
 * @param deps - Host callbacks
 * @returns The rows under "Browse by"
 */
export function createShopMenu(deps: FieldMenuDeps): ShopMenu {
    const suggestionsOf = createShopSuggestionSource();
    const getShopSuggestions = (): readonly ShopSuggestion[] => suggestionsOf(deps.getTrades());

    function shopAction(suggestion: ShopSuggestion, completes = false): MenuEntry {
        const current = isSameShop(deps.getScope().shop, suggestion.filter);
        const action: ActionSuggestion = {
            current,
            label: suggestion.label,
            detail: suggestion.detail,
            actionLabel: suggestion.kind === 'shop' ? 'Show only this shop' : 'Show only shops of this player',
            tone: 'who',
            ...(completes && { completes }),
            accept: () => { deps.setShop(current ? undefined : suggestion.filter); },
        };
        return { kind: 'action', action };
    }

    /**
     * The pinned "Admin shops" row: the server's own shops as one group,
     * picked in place like a category
     * @param counts - What the sellers would show with the current search
     * @returns Menu row
     */
    function adminAction(counts: SellerCounts): MenuEntry {
        const { shop, filters } = deps.getScope();
        const current = isAdminFilter(shop) && shop?.shop === undefined;
        const results = plural(counts.adminResults, filters.bestPerItem ? 'item' : 'trade');
        const action: ActionSuggestion = {
            current,
            label: ADMIN_SHOPS_LABEL,
            detail: `${plural(counts.adminShops, 'shop')} · ${results}`,
            actionLabel: 'Show only the admin shops',
            tone: 'who',
            empty: counts.adminResults === 0,
            keepOpen: true,
            accept: () => { deps.setShop(current ? undefined : ADMIN_SHOPS_FILTER); },
        };
        return { kind: 'action', action };
    }

    const shopSubmenu: Submenu = {
        id: SHOP_SUBMENU_ID,
        title: 'Shops & owners',
        layout: 'list',
        getEntries: (query) => {
            const all = getShopSuggestions();
            const shops = query.trim()
                ? rankShopSuggestions(all, query, all.length)
                : all.toSorted(byTrades);
            return shops.map(suggestion => shopAction(suggestion));
        },
    };

    /**
     * The "Browse by" rows after the biomes: Admin shops (when the data has them), shops whose
     * name matches the typed text, and the list of all shops and owners.
     * The counts follow the current search, like the category counts.
     * @param typed - Text typed in the field
     * @returns Menu rows under "Browse by"
     */
    function getSoldBy(typed: string): readonly MenuEntry[] {
        const { shop, filters } = deps.getScope();
        const counts = countSellers({ trades: deps.getTrades(), match: deps.createSearchMatcher('shop'), perItem: filters.bestPerItem });
        const all = getShopSuggestions();
        const admin = all.find(suggestion => suggestion.kind === 'owner' && isAdminFilter(suggestion.filter));
        const typedShops = rankShopSuggestions(all, typed, MAX_TYPED_SHOPS).filter(suggestion => suggestion !== admin);
        return [
            ...(admin ? [adminAction(counts)] : []),
            ...typedShops.map(suggestion => shopAction(suggestion, true)),
            {
                kind: 'submenu', label: 'Shops & owners',
                detail: shop ? formatShopFilter(shop) : plural(counts.owners, 'owner'),
                tone: 'who', submenu: shopSubmenu,
            },
        ];
    }

    return { getEntries: getSoldBy };
}
