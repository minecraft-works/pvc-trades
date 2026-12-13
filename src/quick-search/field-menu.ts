/**
 * What the Buying and Paying field menus offer. Both open on the same
 * lenses (shown as "Categories"; one per field, picked in place), each with
 * the number of results picking it would show for the current search, and a
 * Biomes row under "Browse by" that opens the list of biomes (one per field,
 * on top of the category; biome-menu.ts).
 * Buying lists its filters first (filter-menu.ts: new trades, the price
 * change and Nearby one step down, and the rest), shows the busiest
 * categories as large tiles, and puts what opens a list or narrows to a
 * seller (biomes, admin shops, shops and owners: shop-menu.ts) under
 * "Browse by", where Exclude categories and the hidden shops follow
 * (exclude-menu.ts); Paying only has lenses and biomes on the cost items. The
 * menu stays while typing: the counts follow the search and shops and biomes
 * whose name matches the text join "Browse by". Builds the rows the
 * autocomplete shows; the choices go to the search scope (see ADR-023).
 *
 * @module quick-search/field-menu
 */

import { type BiomeId, BIOMES } from '../search/biomes.js';
import { type Lens, LENSES, type LensId, paysWithLens, receivesFromLens } from '../search/lenses.js';
import type { SearchSide } from '../search/scope.js';
import { biomePart, createLensCountCheck, getScopeLens, lensCountPart } from '../search/scope-sides.js';
import type { Trade } from '../types.js';
import { biomeCheck, createBiomeMenu } from './biome-menu.js';
import type { ExcludeMenuModule, FieldMenuDeps, SearchMatcher } from './field-menu-deps.js';
import { createFilterMenu } from './filter-menu.js';
import { byLabel, plural } from './menu-format.js';
import type { ActionSuggestion, FieldMenu, MenuEntry } from './menu-model.js';
import { createShopMenu } from './shop-menu.js';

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
const MENU_LENSES: readonly Lens[] = LENSES.toSorted(byLabel);

/** Categories shown as large tiles in the Buying menu; the others follow in a compact list */
const FEATURED_LENSES: ReadonlySet<LensId> = new Set<LensId>(['currency', 'claims', 'collectibles', 'mapart']);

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
 * A category's row in a field's menu
 * @param side - Buying or Paying
 * @param deps - Host callbacks
 * @param lens - The category
 * @param count - Results picking it would show
 * @returns The row; picking it sets the field's category, or drops it when it is the current one
 */
function lensAction(side: SearchSide, deps: FieldMenuDeps, lens: Lens, count: number): MenuEntry {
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
 * Build the menu of one search field.
 * @param side - Buying or Paying
 * @param deps - Host callbacks
 * @returns Field menu for the field's autocomplete
 */
export function createFieldMenu(side: SearchSide, deps: FieldMenuDeps): FieldMenu {
    /**
     * Count what each category would show with the current search
     * @returns The category rows of some lenses, with those counts
     */
    function countLensRows(): (lenses: readonly Lens[]) => readonly MenuEntry[] {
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
        return lenses => lenses.map(lens => lensAction(side, deps, lens, counts.get(lens.id) ?? 0));
    }

    const biomeMenu = createBiomeMenu({
        side,
        deps,
        countBiomes: (): ReadonlyMap<BiomeId, number> => {
            deps.loadBiomes();
            return countPerOption({
                trades: deps.getTrades(), match: deps.createSearchMatcher(biomePart(side)), perItem: deps.getScope().filters.bestPerItem,
                ids: BIOMES.map(biome => biome.id), isIn: biomeCheck(side),
            });
        },
    });
    const filterMenu = createFilterMenu(deps);
    const shopMenu = createShopMenu(deps);

    let excludeMenu: ReturnType<ExcludeMenuModule['createExcludeMenu']> | undefined;

    /**
     * Exclude categories and the hidden shops (exclude-menu.ts), once loaded
     * @returns Menu rows; none until the module has loaded
     */
    function getExcludeEntries(): readonly MenuEntry[] {
        excludeMenu ??= deps.getExcludeMenu()?.createExcludeMenu(deps);
        return excludeMenu?.getEntries() ?? [];
    }

    /**
     * The field's menu. Buying: filters first (the ones to reach in one click),
     * then the categories (the busiest ones as tiles, the rest compact) and
     * what opens a list or narrows to a seller. Paying: categories and biomes.
     * @param typed - Text typed in the field; shops and biomes whose name matches it join "Browse by"
     * @returns Menu rows
     */
    function getMenu(typed: string): readonly MenuEntry[] {
        const lensRows = countLensRows();
        const biomes = biomeMenu.getEntries(typed);
        if (side === 'pay') {
            return [
                { kind: 'heading', label: 'Categories', section: 'categories' },
                ...lensRows(MENU_LENSES),
                { kind: 'heading', label: 'Browse by', section: 'browse' },
                ...biomes,
            ];
        }
        return [
            ...filterMenu.getEntries(),
            { kind: 'heading', label: 'Categories', section: 'featured' },
            ...lensRows(MENU_LENSES.filter(lens => FEATURED_LENSES.has(lens.id))),
            { kind: 'heading', label: '', section: 'more' },
            ...lensRows(MENU_LENSES.filter(lens => !FEATURED_LENSES.has(lens.id))),
            { kind: 'heading', label: 'Browse by', section: 'browse' },
            ...biomes,
            ...shopMenu.getEntries(typed),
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
