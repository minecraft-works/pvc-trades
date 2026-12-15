/**
 * The price change filter (ADR-023): the offers at a pair's cheapest price,
 * when that price moved at least `PRICE_TRENDS.FLAT_PCT` % in one direction
 * over the last hour, 24 hours or 7 days, read from the history Worker's
 * `/trends` (ADR-029). Pure helpers for its options, labels and URL value.
 *
 * @module search/price-change
 */

import type { PriceWindow, RowTrend } from '../history/price-trend.js';

/** The price change filter (ADR-023): pairs that moved this way over this window */
export interface PriceChange {
    readonly direction: RowTrend['direction'];
    readonly window: PriceWindow;
}

/** The windows, in menu order, with their words (`unit` as in "24-hour price changes") */
export const PRICE_WINDOWS: readonly { readonly id: PriceWindow; readonly short: string; readonly long: string; readonly label: string; readonly unit: string }[] = [
    { id: '1h', short: '1 h', long: 'the last hour', label: 'Last hour', unit: '1-hour' },
    { id: '24h', short: '24 h', long: 'the last 24 hours', label: 'Last 24 hours', unit: '24-hour' },
    { id: '7d', short: '7 d', long: 'the last 7 days', label: 'Last 7 days', unit: '7-day' },
];

/** A direction of the filter, with its words */
interface DirectionSpec {
    readonly id: PriceChange['direction'];
    /** In the URL value */
    readonly param: string;
    readonly verb: string;
    readonly arrow: string;
}

const DROPPED: DirectionSpec = { id: 'down', param: 'drop', verb: 'dropped', arrow: '▼' };
const ROSE: DirectionSpec = { id: 'up', param: 'rise', verb: 'rose', arrow: '▲' };

/** The directions, in menu order: what a buyer looks for first */
export const PRICE_DIRECTIONS: readonly DirectionSpec[] = [DROPPED, ROSE];

/**
 * The window's words
 * @param window - Window
 * @returns Its short and long words
 */
function windowOf(window: PriceWindow): (typeof PRICE_WINDOWS)[number] {
    return PRICE_WINDOWS.find(entry => entry.id === window) ?? { id: window, short: window, long: window, label: window, unit: window };
}

/**
 * The direction's words
 * @param direction - Direction
 * @returns Its spec
 */
function directionOf(direction: PriceChange['direction']): DirectionSpec {
    return direction === 'down' ? DROPPED : ROSE;
}

/**
 * The filter as a URL value
 * @param change - Filter
 * @returns E.g. "drop-24h"
 */
export function toPriceChangeValue(change: PriceChange): string {
    return `${directionOf(change.direction).param}-${change.window}`;
}

/**
 * Read the filter from its URL value
 * @param value - E.g. "drop-24h"; anything else is no filter
 * @returns The filter, or undefined
 */
export function readPriceChangeValue(value: string | null | undefined): PriceChange | undefined {
    const match = /^(?<direction>drop|rise)-(?<window>1h|24h|7d)$/.exec(value?.trim().toLowerCase() ?? '');
    const window = PRICE_WINDOWS.find(entry => entry.id === match?.groups?.['window'])?.id;
    if (!match || !window) { return undefined; }
    return { window, direction: match.groups?.['direction'] === 'drop' ? 'down' : 'up' };
}

/**
 * The direction and window, as in the menu row
 * @param change - Filter
 * @returns E.g. "▼ 24 h"
 */
export function priceChangeShortLabel(change: PriceChange): string {
    return `${directionOf(change.direction).arrow} ${windowOf(change.window).short}`;
}

/**
 * The pill text
 * @param change - Filter
 * @returns E.g. "Cheapest ▼ 24 h"
 */
export function priceChangePillLabel(change: PriceChange): string {
    return `Cheapest ${priceChangeShortLabel(change)}`;
}

/**
 * The filter in words
 * @param change - Filter
 * @returns E.g. "Cheapest price dropped in the last 24 hours"
 */
export function describePriceChange(change: PriceChange): string {
    return `Cheapest price ${directionOf(change.direction).verb} in ${windowOf(change.window).long}`;
}

/**
 * Whether two filters are the same
 * @param a - A filter, if any
 * @param b - Another
 * @returns True when both are set and equal
 */
export function isSamePriceChange(a: PriceChange | undefined, b: PriceChange): boolean {
    return a?.direction === b.direction && a.window === b.window;
}

/** What the trends say about a window, for the empty results of the price change filter */
export interface TrendsState {
    /** A history Worker is configured and has not answered yet (trends load after the first data load) */
    readonly pending: boolean;
    /** The window has trends */
    readonly hasWindow: boolean;
    /** From when the history is old enough for the window (unix seconds), if it is not yet (see price-window-availability.ts) */
    readonly availableFrom?: number | undefined;
    /** The Worker said how old the history is, so an empty window that is old enough had no moves */
    readonly historyKnown?: boolean;
}

/** Why the price change filter finds nothing, as far as the trends explain it */
export type NoPriceChangesReason = 'loading' | 'not-yet' | 'no-moves' | 'no-data';

/**
 * Why the price change filter finds nothing, if the trends explain it: still
 * loading (no hint that would invite removing a filter from a shared link),
 * the history is too young for the window, nothing moved over a window the
 * history covers, or no changes recorded (no history Worker, its answer or
 * failure came, and the window is empty)
 * @param state - The trends' state
 * @returns The reason, or undefined when the window has trends
 */
export function explainNoPriceChanges(state: TrendsState): NoPriceChangesReason | undefined {
    if (state.hasWindow) { return undefined; }
    if (state.pending) { return 'loading'; }
    if (state.availableFrom !== undefined) { return 'not-yet'; }
    return state.historyKnown ? 'no-moves' : 'no-data';
}

/**
 * The hint of the empty results for a reason
 * @param reason - Why nothing is found
 * @param window - The filter's window
 * @param availableFrom - When the window gets data, as `formatAvailableFrom()` words it, for `not-yet`
 * @returns E.g. "24-hour price changes are available from tomorrow 06:00"
 */
export function describeNoPriceChanges(reason: NoPriceChangesReason, window: PriceWindow, availableFrom = 'later'): string {
    const { long, unit } = windowOf(window);
    switch (reason) {
        case 'loading': { return 'Loading price changes…'; }
        case 'not-yet': { return `${unit} price changes are available ${availableFrom}`; }
        case 'no-moves': { return `No price changes in ${long}`; }
        case 'no-data': { return 'No price changes recorded for this period yet'; }
    }
}
