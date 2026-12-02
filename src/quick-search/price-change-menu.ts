/**
 * The price change submenu of the Buying field (ADR-023): price dropped or
 * rose, over the last hour, 24 hours or 7 days, each with the number of
 * results picking it would show for the current search. Opened from its row
 * under Filters, or from its pill.
 *
 * @module quick-search/price-change-menu
 */

import { isSamePriceChange, PRICE_DIRECTIONS, PRICE_WINDOWS, toPriceChangeValue } from '../search/price-change.js';
import type { SearchScope } from '../search/scope.js';
import type { FilterResult, PriceChange, PriceWindow, RowTrend, Trade } from '../types.js';
import type { ActionSuggestion, MenuEntry, Submenu } from './menu-model.js';

/** ID of the price change submenu, e.g. to open it from its pill */
export const PRICE_CHANGE_SUBMENU_ID = 'price-change';

/** Dependencies from the field menu */
export interface PriceChangeMenuDeps {
    getTrades: () => readonly Trade[];
    getScope: () => SearchScope;
    /** The current search without the price change filter */
    createSearchMatcher: () => (trade: Trade) => FilterResult | undefined;
    setPriceChange: (change: PriceChange | undefined) => void;
    /** A trade's price trend over a window (the trend store) */
    getTrend: (trade: Trade, window: PriceWindow) => RowTrend | undefined;
}

/** The six choices, dropped first */
const CHANGES: readonly PriceChange[] = PRICE_DIRECTIONS.flatMap(direction => PRICE_WINDOWS.map((window): PriceChange => ({ direction: direction.id, window: window.id })));

/**
 * How many results each choice would show with the current search. Best per
 * item keeps one trade per item name, so then item names are counted.
 * @param deps - Trades, search and trends
 * @returns Result count per choice, by its URL value
 */
function countChanges(deps: PriceChangeMenuDeps): ReadonlyMap<string, number> {
    const match = deps.createSearchMatcher();
    const perItem = deps.getScope().filters.bestPerItem;
    const found = new Map(CHANGES.map(change => [toPriceChangeValue(change), new Set<string>()]));
    for (const [index, trade] of deps.getTrades().entries()) {
        const result = match(trade);
        if (!result) { continue; }
        const key = perItem ? result.displayName.toLowerCase() : String(index);
        for (const window of PRICE_WINDOWS) {
            const direction = deps.getTrend(trade, window.id)?.direction;
            if (direction) { found.get(toPriceChangeValue({ direction, window: window.id }))?.add(key); }
        }
    }
    return new Map([...found].map(([value, keys]) => [value, keys.size]));
}

/**
 * Create the submenu
 * @param deps - Field menu callbacks
 * @returns The submenu
 */
export function createPriceChangeSubmenu(deps: PriceChangeMenuDeps): Submenu {
    function changeAction(change: PriceChange, count: number): MenuEntry {
        const current = isSamePriceChange(deps.getScope().priceChange, change);
        const direction = PRICE_DIRECTIONS.find(entry => entry.id === change.direction);
        const window = PRICE_WINDOWS.find(entry => entry.id === change.window);
        const action: ActionSuggestion = {
            current,
            label: window?.label ?? change.window,
            detail: count.toLocaleString(),
            spokenDetail: `${count.toLocaleString()} trade${count === 1 ? '' : 's'}`,
            actionLabel: `Only trades whose price ${direction?.verb ?? ''}`,
            tone: 'how',
            empty: count === 0,
            accept: () => { deps.setPriceChange(current ? undefined : change); },
        };
        return { kind: 'action', action };
    }

    return {
        id: PRICE_CHANGE_SUBMENU_ID,
        title: 'Price change',
        layout: 'list',
        getEntries: () => {
            const counts = countChanges(deps);
            return PRICE_DIRECTIONS.flatMap(direction => [
                { kind: 'heading', label: `Price ${direction.verb}` } as const,
                ...CHANGES.filter(change => change.direction === direction.id)
                    .map(change => changeAction(change, counts.get(toPriceChangeValue(change)) ?? 0)),
            ]);
        },
    };
}
