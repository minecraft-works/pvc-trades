/**
 * The Filters section that opens the Buying menu: new trades, then the price
 * change (dropped or rose over the last hour, 24 hours or 7 days,
 * price-change-menu.ts) and Nearby (nearby-menu.ts) one step down, then the
 * other filters. The filters are ticked in place and keep the menu open
 * (see ADR-023).
 *
 * @module quick-search/filter-menu
 */

import { priceChangeShortLabel } from '../search/price-change.js';
import { TRADE_FILTERS, type TradeFilterSpec } from '../search/scope.js';
import type { QuickFilters } from '../types.js';
import type { FieldMenuDeps } from './field-menu-deps.js';
import type { MenuEntry, Submenu } from './menu-model.js';
import { createPriceChangeSubmenu } from './price-change-menu.js';
import { NEARBY_SUBMENU_ID } from './submenu-ids.js';

/** Filters in the order the Buying menu lists them (Alt+1…4 keep the order of TRADE_FILTERS) */
const FILTER_MENU_ORDER: readonly (keyof QuickFilters)[] = ['newOnly', 'dealsOnly', 'bestPerItem', 'shulkersOnly'];
const MENU_FILTERS: readonly TradeFilterSpec[] = TRADE_FILTERS.toSorted(
    (a, b) => FILTER_MENU_ORDER.indexOf(a.key) - FILTER_MENU_ORDER.indexOf(b.key),
);

/** The Filters section of the Buying menu */
interface FilterMenu {
    /** The heading, the filters and the Price change and Nearby rows */
    readonly getEntries: () => readonly MenuEntry[];
}

/**
 * Build the Filters section of the Buying menu
 * @param deps - Host callbacks
 * @returns The section
 */
export function createFilterMenu(deps: FieldMenuDeps): FilterMenu {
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

    return {
        getEntries: () => {
            const [firstFilter, ...otherFilters] = MENU_FILTERS;
            return [
                { kind: 'heading', label: 'Filters', section: 'filters' },
                ...(firstFilter ? [filterToggle(firstFilter)] : []),
                priceChangeEntry(),
                nearbyEntry(),
                ...otherFilters.map(spec => filterToggle(spec)),
            ];
        },
    };
}
