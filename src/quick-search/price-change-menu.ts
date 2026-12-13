/**
 * The price change submenu of the Buying field (ADR-023): price dropped or
 * rose, over the last hour, 24 hours or 7 days, each with the number of
 * results picking it would show for the current search. Opened from its row
 * under Filters, or from its pill.
 *
 * @module quick-search/price-change-menu
 */

import type { PriceWindow, RowTrend } from '../history/price-trend.js';
import { isSamePriceChange, PRICE_DIRECTIONS, PRICE_WINDOWS, type PriceChange, toPriceChangeValue } from '../search/price-change.js';
import { formatAvailableFrom, type TrendHistory, windowAvailableFrom } from '../search/price-window-availability.js';
import type { SearchScope } from '../search/scope.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import type { ActionSuggestion, MenuEntry, Submenu } from './menu-model.js';
import { PRICE_CHANGE_SUBMENU_ID } from './submenu-ids.js';

/** Dependencies from the field menu */
export interface PriceChangeMenuDeps {
    getTrades: () => readonly Trade[];
    getScope: () => SearchScope;
    /** The current search without the price change filter */
    createSearchMatcher: () => (trade: Trade) => FilterResult | undefined;
    setPriceChange: (change: PriceChange | undefined) => void;
    /** A trade's price trend over a window (the trend store) */
    getTrend: (trade: Trade, window: PriceWindow) => RowTrend | undefined;
    /** How long the price history is, once the trends have loaded (the trend store) */
    getHistory: () => TrendHistory | undefined;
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
    function changeAction(change: PriceChange, count: number, availableFrom: number | undefined): MenuEntry {
        const current = isSamePriceChange(deps.getScope().priceChange, change);
        const direction = PRICE_DIRECTIONS.find(entry => entry.id === change.direction);
        const window = PRICE_WINDOWS.find(entry => entry.id === change.window);
        // A window the history is too young for shows when it opens, not a count
        const note = availableFrom === undefined ? undefined : formatAvailableFrom(availableFrom, { now: Date.now() });
        const trades = `${count.toLocaleString()} trade${count === 1 ? '' : 's'}`;
        const spokenDetail = note === undefined ? trades : `available ${note}`;
        const action: ActionSuggestion = {
            current,
            spokenDetail,
            label: window?.label ?? change.window,
            detail: note ?? count.toLocaleString(),
            actionLabel: `Only the cheapest offers, whose price ${direction?.verb ?? ''}`,
            tone: 'how',
            empty: note === undefined && count === 0,
            disabled: note !== undefined,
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
            const history = deps.getHistory();
            return PRICE_DIRECTIONS.flatMap(direction => [
                { kind: 'heading', label: `Price ${direction.verb}` } as const,
                ...CHANGES.filter(change => change.direction === direction.id)
                    .map(change => changeAction(change, counts.get(toPriceChangeValue(change)) ?? 0, windowAvailableFrom(history, change.window))),
            ]);
        },
    };
}
