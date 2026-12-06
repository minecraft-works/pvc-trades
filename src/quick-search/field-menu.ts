/**
 * What the Buying and Paying field menus offer. Both open on the same
 * lenses (shown as "Categories"; one per field, picked in place), each with
 * the number of results picking it would show for the current search, and a
 * Biomes row under "Browse by" that opens the list of biomes (one per field,
 * on top of the category).
 * Buying lists its filters first (new trades, the price change (dropped or
 * rose over the last hour, 24 hours or 7 days) and Nearby one step down, and the
 * rest), shows the busiest categories as large tiles, and puts what opens a
 * list or narrows to a seller (biomes, admin shops, shops and owners) under
 * "Browse by", where Exclude categories and the hidden shops follow
 * (exclude-menu.ts); Paying only has lenses and biomes on the cost items. The
 * menu stays while typing: the counts follow the search and shops and biomes
 * whose name matches the text join "Browse by". Builds the rows the
 * autocomplete shows; the choices go to the search scope (see ADR-023).
 *
 * @module quick-search/field-menu
 */

import { type Biome, type BiomeId, BIOMES, paysWithBiome, receivesFromBiome } from '../search/biomes.js';
import { type Lens, LENSES, type LensId, paysWithLens, receivesFromLens } from '../search/lenses.js';
import type { NearbyDescription, NearbyFilter } from '../search/nearby.js';
import { priceChangeShortLabel } from '../search/price-change.js';
import type { TrendHistory } from '../search/price-window-availability.js';
import {
    biomePart, createLensCountCheck, getScopeBiome, getScopeLens, lensCountPart, type ScopePart, type SearchScope, type SearchSide, TRADE_FILTERS,
    type TradeFilterSpec,
} from '../search/scope.js';
import { ADMIN_SHOPS_FILTER, ADMIN_SHOPS_LABEL, formatShopFilter, isAdminFilter, isAdminShop, rankShopSuggestions, type ShopSuggestion } from '../search/shop-filter.js';
import type { FilterResult, PriceChange, PriceWindow, QuickFilters, RowTrend, ShopFilter, Trade } from '../types.js';
import type { ActionSuggestion, FieldMenu, MenuEntry, Submenu } from './menu-model.js';
import { createPriceChangeSubmenu } from './price-change-menu.js';

/** ID of the shop submenu, e.g. to open it from a shop pill */
export const SHOP_SUBMENU_ID = 'shops';

/** ID of a field's Biomes submenu, e.g. to open it from a biome pill */
export const BIOME_SUBMENU_ID = 'biomes';

/** ID of the Exclude categories submenu, e.g. to open it from a "not Map Art" pill */
export const EXCLUDE_SUBMENU_ID = 'exclude';

/** ID of the Hidden shops & owners submenu, e.g. to open it from the empty-results hint */
export const HIDDEN_SUBMENU_ID = 'hidden';
/** ID of the Nearby submenu, e.g. to open it from its pill */
export const NEARBY_SUBMENU_ID = 'nearby';

/** Shops and owners whose name matches the typed text, listed under "Browse by" */
const MAX_TYPED_SHOPS = 3;

/** Biomes whose name matches the typed text, listed after the Biomes row */
const MAX_TYPED_BIOMES = 3;

/** Letters to type before biomes are offered by name */
const MIN_TYPED_BIOME_CHARS = 3;

/** Whether the current search lists a trade, see SearchSortHandler.createSearchMatcher */
type SearchMatcher = (trade: Trade) => FilterResult | undefined;

/** What the sellers under "Browse by" would show with the current search */
interface SellerCounts {
    /** Owners with at least one result */
    readonly owners: number;
    /** Admin shop locations with at least one result */
    readonly adminShops: number;
    /** Results in admin shops (items with Best per item) */
    readonly adminResults: number;
}

/** The rows that leave things out: exclude-menu.ts, loaded on demand */
export interface ExcludeMenuModule {
    readonly createExcludeMenu: (deps: FieldMenuDeps) => { readonly getEntries: () => readonly MenuEntry[] };
}

/** Dependencies from the host module */
export interface FieldMenuDeps {
    getTrades: () => readonly Trade[];
    /** Shop and owner suggestions for the current trades */
    getShopSuggestions: () => readonly ShopSuggestion[];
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

function plural(count: number, word: string): string {
    return `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;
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
 * How many results each lens or biome of one field would show with the
 * current search. Best per item keeps one trade per item name, so then item
 * names are counted.
 * @param options - What to count
 * @param options.trades - All trades
 * @param options.match - The current search without this field's lens (or biome)
 * @param options.perItem - Whether Best per item is on
 * @param options.ids - Lenses or biomes to count
 * @param options.isIn - Whether a trade is in one of them, on this field's side
 * @returns Result count per lens or biome
 */
export function countPerOption<Id extends string>(options: {
    trades: readonly Trade[];
    match: SearchMatcher;
    perItem: boolean;
    ids: readonly Id[];
    isIn: (trade: Trade, id: Id) => boolean;
}): ReadonlyMap<Id, number> {
    const { trades, match, perItem, ids, isIn } = options;
    const found = new Map<Id, Set<string>>(ids.map(id => [id, new Set<string>()]));
    for (const [index, trade] of trades.entries()) {
        const result = match(trade);
        if (!result) { continue; }
        const key = perItem ? result.displayName.toLowerCase() : String(index);
        for (const id of ids) {
            if (isIn(trade, id)) { found.get(id)?.add(key); }
        }
    }
    return new Map([...found].map(([id, keys]) => [id, keys.size]));
}

const LENS_BY_ID: ReadonlyMap<LensId, Lens> = new Map(LENSES.map(lens => [lens.id, lens]));
const BIOME_BY_ID: ReadonlyMap<BiomeId, Biome> = new Map(BIOMES.map(biome => [biome.id, biome]));

/**
 * Categories and biomes in the menu are listed by name, so a long grid is easy to scan
 * @param a - First option
 * @param a.label - Its name
 * @param b - Second option
 * @param b.label - Its name
 * @returns Negative when a comes first
 */
function byLabel(a: { readonly label: string }, b: { readonly label: string }): number {
    return a.label.localeCompare(b.label);
}
const MENU_LENSES: readonly Lens[] = LENSES.toSorted(byLabel);
const MENU_BIOMES: readonly Biome[] = BIOMES.toSorted(byLabel);

/** Categories shown as large tiles in the Buying menu; the others follow in a compact list */
const FEATURED_LENSES: ReadonlySet<LensId> = new Set<LensId>(['currency', 'claims', 'collectibles', 'mapart']);

/** Filters in the order the Buying menu lists them (Alt+1…4 keep the order of TRADE_FILTERS) */
const FILTER_MENU_ORDER: readonly (keyof QuickFilters)[] = ['newOnly', 'dealsOnly', 'bestPerItem', 'shulkersOnly'];
const MENU_FILTERS: readonly TradeFilterSpec[] = TRADE_FILTERS.toSorted(
    (a, b) => FILTER_MENU_ORDER.indexOf(a.key) - FILTER_MENU_ORDER.indexOf(b.key),
);

/**
 * Biomes whose name contains the text
 * @param text - Typed text
 * @returns Biomes, by name; all of them for no text
 */
function matchBiomes(text: string): readonly Biome[] {
    const typed = text.trim().toLowerCase();
    return typed ? MENU_BIOMES.filter(biome => biome.label.toLowerCase().includes(typed)) : MENU_BIOMES;
}

/**
 * Whether a trade is in a lens on one field's side
 * @param side - Buying (received item) or Paying (cost items)
 * @returns Check for a trade and a lens ID
 */
export function lensCheck(side: SearchSide): (trade: Trade, id: LensId) => boolean {
    const isIn = side === 'buy' ? receivesFromLens : paysWithLens;
    return (trade, id) => {
        const lens = LENS_BY_ID.get(id);
        return lens !== undefined && isIn(trade, lens);
    };
}

/**
 * Whether a trade is in a biome on one field's side
 * @param side - Buying (received item) or Paying (cost items)
 * @returns Check for a trade and a biome ID
 */
function biomeCheck(side: SearchSide): (trade: Trade, id: BiomeId) => boolean {
    const isIn = side === 'buy' ? receivesFromBiome : paysWithBiome;
    return (trade, id) => {
        const biome = BIOME_BY_ID.get(id);
        return biome !== undefined && isIn(trade, biome);
    };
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
 * Build the menu of one search field.
 * @param side - Buying or Paying
 * @param deps - Host callbacks
 * @returns Field menu for the field's autocomplete
 */
export function createFieldMenu(side: SearchSide, deps: FieldMenuDeps): FieldMenu {
    function lensAction(lens: Lens, count: number): MenuEntry {
        const current = getScopeLens(deps.getScope(), side) === lens.id;
        const action: ActionSuggestion = {
            current,
            label: lens.label,
            detail: count.toLocaleString(),
            spokenDetail: plural(count, 'trade'),
            actionLabel: side === 'buy' ? 'Only buy items in this category' : 'Only pay with items in this category',
            tone: 'what',
            empty: count === 0,
            // Like the filters: picking a category keeps the menu and the search, so a filter can be ticked next
            keepOpen: true,
            accept: () => { deps.setLens(side, current ? undefined : lens.id); },
        };
        return { kind: 'action', action };
    }

    /**
     * A biome tile in the Biomes submenu; picking it closes the menu, like a shop
     * @param biome - Biome
     * @param count - Results picking it would show
     * @returns Menu row
     */
    function biomeAction(biome: Biome, count: number): MenuEntry {
        const current = getScopeBiome(deps.getScope(), side) === biome.id;
        const action: ActionSuggestion = {
            current,
            label: biome.label,
            detail: count.toLocaleString(),
            spokenDetail: plural(count, 'trade'),
            actionLabel: side === 'buy' ? 'Only buy items from this biome' : 'Only pay with items from this biome',
            tone: 'what',
            empty: count === 0,
            accept: () => { deps.setBiome(side, current ? undefined : biome.id); },
        };
        return { kind: 'action', action };
    }

    /**
     * Results each biome would show with the current search
     * @returns Count per biome
     */
    function countBiomes(): ReadonlyMap<BiomeId, number> {
        deps.loadBiomes();
        return countPerOption({
            trades: deps.getTrades(), match: deps.createSearchMatcher(biomePart(side)), perItem: deps.getScope().filters.bestPerItem,
            ids: BIOMES.map(biome => biome.id), isIn: biomeCheck(side),
        });
    }

    /**
     * The Biomes submenu: every biome with the number of results picking it
     * would show, filtered by the text typed since opening it
     * @param query - Text typed in the submenu
     * @returns Menu rows
     */
    function getBiomeEntries(query: string): readonly MenuEntry[] {
        const counts = countBiomes();
        // An unlabelled section, so the grid lays the biomes out (the back row names the list)
        return [
            { kind: 'heading', label: '', section: 'biomes' },
            ...matchBiomes(query).map(biome => biomeAction(biome, counts.get(biome.id) ?? 0)),
        ];
    }

    const biomeSubmenu: Submenu = { id: BIOME_SUBMENU_ID, title: 'Biomes', layout: 'grid', getEntries: getBiomeEntries };

    /**
     * Biomes named by the typed text, offered after the Biomes row, so
     * "jungle" finds the biome without opening its list
     * @param typed - Text typed in the field
     * @returns Menu rows; none for fewer than three letters
     */
    function getTypedBiomes(typed: string): readonly MenuEntry[] {
        if (typed.trim().length < MIN_TYPED_BIOME_CHARS) { return []; }
        const found = matchBiomes(typed).slice(0, MAX_TYPED_BIOMES);
        if (found.length === 0) { return []; }
        const counts = countBiomes();
        return found.map(biome => biomeAction(biome, counts.get(biome.id) ?? 0));
    }

    /**
     * The Biomes row under "Browse by": the picked biome, if any
     * @returns Menu row
     */
    function biomeTile(): MenuEntry {
        const id = getScopeBiome(deps.getScope(), side);
        const picked = id === undefined ? undefined : BIOME_BY_ID.get(id);
        return { kind: 'submenu', label: 'Biomes', detail: picked?.label ?? '', tone: 'what', submenu: biomeSubmenu };
    }

    function shopAction(suggestion: ShopSuggestion): MenuEntry {
        const current = isSameShop(deps.getScope().shop, suggestion.filter);
        const action: ActionSuggestion = {
            current,
            label: suggestion.label,
            detail: suggestion.detail,
            actionLabel: suggestion.kind === 'shop' ? 'Show only this shop' : 'Show only shops of this player',
            tone: 'who',
            accept: () => { deps.setShop(current ? undefined : suggestion.filter); },
        };
        return { kind: 'action', action };
    }

    function filterToggle(spec: TradeFilterSpec): MenuEntry {
        const shortcut = TRADE_FILTERS.indexOf(spec) + 1;
        return {
            kind: 'toggle',
            label: spec.menuLabel,
            detail: `Alt+${shortcut}`,
            title: `${spec.title} (Alt+${shortcut})`,
            checked: deps.getScope().filters[spec.key],
            toggle: () => { deps.toggleFilter(spec.key); },
        };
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

    /**
     * The "Browse by" rows after the biomes: Admin shops (when the data has them), shops whose
     * name matches the typed text, and the list of all shops and owners.
     * The counts follow the current search, like the category counts.
     * @param typed - Text typed in the field
     * @param counts - What the sellers would show with the current search
     * @returns Menu rows under "Browse by"
     */
    function getSoldBy(typed: string, counts: SellerCounts): readonly MenuEntry[] {
        const { shop } = deps.getScope();
        const all = deps.getShopSuggestions();
        const admin = all.find(suggestion => suggestion.kind === 'owner' && isAdminFilter(suggestion.filter));
        const typedShops = rankShopSuggestions(all, typed, MAX_TYPED_SHOPS).filter(suggestion => suggestion !== admin);
        return [
            ...(admin ? [adminAction(counts)] : []),
            ...typedShops.map(suggestion => shopAction(suggestion)),
            {
                kind: 'submenu', label: 'Shops & owners',
                detail: shop ? formatShopFilter(shop) : plural(counts.owners, 'owner'),
                tone: 'who', submenu: shopSubmenu,
            },
        ];
    }

    const shopSubmenu: Submenu = {
        id: SHOP_SUBMENU_ID,
        title: 'Shops & owners',
        layout: 'list',
        getEntries: (query) => {
            const all = deps.getShopSuggestions();
            const shops = query.trim()
                ? rankShopSuggestions(all, query, all.length)
                : all.toSorted(byTrades);
            return shops.map(suggestion => shopAction(suggestion));
        },
    };

    let excludeMenu: ReturnType<ExcludeMenuModule['createExcludeMenu']> | undefined;

    /**
     * Exclude categories and the hidden shops (exclude-menu.ts), once loaded
     * @returns Menu rows; none until the module has loaded
     */
    function getExcludeEntries(): readonly MenuEntry[] {
        excludeMenu ??= deps.getExcludeMenu()?.createExcludeMenu(deps);
        return excludeMenu?.getEntries() ?? [];
    }

    /** Dropped or rose, over the last hour, 24 hours or 7 days (price-change-menu.ts) */
    const priceChangeSubmenu = createPriceChangeSubmenu({
        getTrades: deps.getTrades,
        getScope: deps.getScope,
        setPriceChange: deps.setPriceChange,
        getTrend: deps.getTrend,
        getHistory: deps.getHistory,
        createSearchMatcher: () => deps.createSearchMatcher('priceChange'),
    });

    /**
     * The Price change row: the active change, or the windows it offers
     * @returns Menu row
     */
    function priceChangeEntry(): MenuEntry {
        const { priceChange } = deps.getScope();
        return {
            kind: 'submenu', label: 'Price change',
            detail: priceChange ? priceChangeShortLabel(priceChange) : '',
            tone: 'how', submenu: priceChangeSubmenu,
        };
    }

    /** Shops within a radius of the player or spawn; its rows load on demand (nearby-menu.ts) */
    const nearbySubmenu: Submenu = {
        id: NEARBY_SUBMENU_ID,
        title: 'Nearby',
        layout: 'list',
        getEntries: query => deps.getNearbySubmenu()?.getEntries(query) ?? [{ kind: 'heading', label: 'Loading…' }],
    };

    /**
     * The Nearby row: the active radius and origin, if any
     * @returns Menu row
     */
    function nearbyEntry(): MenuEntry {
        const { nearby } = deps.getScope();
        const detail = nearby ? deps.describeNearby(nearby).label : '';
        return { detail, kind: 'submenu', label: 'Nearby', tone: 'how', submenu: nearbySubmenu };
    }

    /**
     * The field's menu. Buying: filters first (the ones to reach in one click),
     * then the categories (the busiest ones as tiles, the rest compact) and
     * what opens a list or narrows to a seller. Paying: categories and biomes.
     * @param typed - Text typed in the field; shops and biomes whose name matches it join "Browse by"
     * @returns Menu rows
     */
    function getMenu(typed: string): readonly MenuEntry[] {
        const scope = deps.getScope();
        // An excluded category counts what picking it (which includes it again) would show
        const isCounted = createLensCountCheck(scope, side);
        const counts = countPerOption({
            trades: deps.getTrades(), match: deps.createSearchMatcher(lensCountPart(side)), perItem: scope.filters.bestPerItem,
            ids: LENSES.map(lens => lens.id),
            isIn: (trade, id) => {
                const lens = LENS_BY_ID.get(id);
                return lens !== undefined && isCounted(trade, lens);
            },
        });
        const lensRows = (lenses: readonly Lens[]): readonly MenuEntry[] => lenses.map(lens => lensAction(lens, counts.get(lens.id) ?? 0));
        const biomes: readonly MenuEntry[] = [biomeTile(), ...getTypedBiomes(typed)];
        if (side === 'pay') {
            return [
                { kind: 'heading', label: 'Categories', section: 'categories' },
                ...lensRows(MENU_LENSES),
                { kind: 'heading', label: 'Browse by', section: 'browse' },
                ...biomes,
            ];
        }
        const [firstFilter, ...otherFilters] = MENU_FILTERS;
        return [
            { kind: 'heading', label: 'Filters', section: 'filters' },
            ...(firstFilter ? [filterToggle(firstFilter)] : []),
            priceChangeEntry(),
            nearbyEntry(),
            ...otherFilters.map(spec => filterToggle(spec)),
            { kind: 'heading', label: 'Categories', section: 'featured' },
            ...lensRows(MENU_LENSES.filter(lens => FEATURED_LENSES.has(lens.id))),
            { kind: 'heading', label: '', section: 'more' },
            ...lensRows(MENU_LENSES.filter(lens => !FEATURED_LENSES.has(lens.id))),
            { kind: 'heading', label: 'Browse by', section: 'browse' },
            ...biomes,
            ...getSoldBy(typed, countSellers({ trades: deps.getTrades(), match: deps.createSearchMatcher('shop'), perItem: scope.filters.bestPerItem })),
            ...getExcludeEntries(),
        ];
    }

    return {
        getActions: query => getMenu(query),
        getRootMenu: () => getMenu(''),
        rootLayout: 'grid',
        removeLast: () => deps.removeLast(side),
    };
}
