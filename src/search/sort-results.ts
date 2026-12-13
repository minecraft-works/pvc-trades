/**
 * Pure multi-column sorting of search results.
 *
 * @module search/sort-results
 */

import { formatTradeCostNames, getTotalCostAmount } from '../trade-cost.js';
import type { Trade } from '../types.js';
import { type DeviationResult, isEstimate } from './deviation.js';
import { distanceFrom, type DistanceOrigin, SPAWN_ORIGIN } from './nearby.js';
import { getRealStock } from './shop-filter.js';
import type { FilterResult } from './trade-filter.js';

export type SortColumn = 
    | 'result-amt' 
    | 'result-name' 
    | 'cost-amt' 
    | 'cost-name' 
    | 'stock' 
    | 'dev'
    | 'distance';

export type SortDirection = 'asc' | 'desc';

/** Sort direction values */
export const SORT = {
    ASC: 'asc' as SortDirection,
    DESC: 'desc' as SortDirection,
} as const;

/** Sort column identifiers */
export const COLUMNS = {
    COST_NAME: 'cost-name',
    RESULT_NAME: 'result-name',
    COST_AMT: 'cost-amt',
    RESULT_AMT: 'result-amt',
} as const;

/** A trade's price compared with other shops, if known */
export type DeviationLookup = (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined;

/** What the deal and distance columns compare by */
interface SortContext {
    readonly getDeviation: DeviationLookup | undefined;
    readonly origin: DistanceOrigin;
}

/**
 * Compare two trades by stock. Admin shops have no real stock (a placeholder
 * for unlimited), so they sink to the bottom, regardless of direction.
 * @param ta - First trade
 * @param tb - Second trade
 * @param multiplier - 1 ascending, -1 descending
 * @returns Sort order
 */
function compareStock(ta: Readonly<Trade>, tb: Readonly<Trade>, multiplier: number): number {
    const stockA = getRealStock(ta);
    const stockB = getRealStock(tb);
    if (stockA === undefined || stockB === undefined) { return Number(stockA === undefined) - Number(stockB === undefined); }
    return multiplier * (stockA - stockB);
}

/**
 * Compare two trades by deal. Trades without a deviation sink to the bottom
 * and cross-currency estimates come after same-currency judgements,
 * regardless of direction.
 * @param ta - First trade
 * @param tb - Second trade
 * @param multiplier - 1 ascending, -1 descending
 * @param getDeviation - Deviation of a trade
 * @returns Sort order
 */
function compareDeviation(ta: Readonly<Trade>, tb: Readonly<Trade>, multiplier: number, getDeviation: DeviationLookup): number {
    const deviationA = getDeviation(ta);
    const deviationB = getDeviation(tb);
    if (!deviationA && !deviationB) { return 0; }
    if (!deviationA) { return 1; }
    if (!deviationB) { return -1; }
    const estimateA = isEstimate(deviationA);
    if (estimateA !== isEstimate(deviationB)) { return estimateA ? 1 : -1; }
    return multiplier * (deviationA.percent - deviationB.percent);
}

/**
 * Compare two results by one column
 * @param a - First result
 * @param b - Second result
 * @param column - Column to compare
 * @param multiplier - 1 ascending, -1 descending
 * @param context - Deviation lookup and distance origin
 * @returns Sort order
 */
function compareByColumn(a: FilterResult, b: FilterResult, column: SortColumn, multiplier: number, context: SortContext): number {
    const ta = a.trade;
    const tb = b.trade;
    switch (column) {
        case 'dev': {
            return context.getDeviation ? compareDeviation(ta, tb, multiplier, context.getDeviation) : 0;
        }
        case 'cost-amt': {
            return multiplier * (getTotalCostAmount(ta) - getTotalCostAmount(tb));
        }
        case 'cost-name': {
            return multiplier * formatTradeCostNames(ta).localeCompare(formatTradeCostNames(tb));
        }
        case 'result-amt': {
            return multiplier * (ta.resultAmount - tb.resultAmount);
        }
        case 'result-name': {
            return multiplier * ta.resultName.localeCompare(tb.resultName);
        }
        case 'stock': {
            return compareStock(ta, tb, multiplier);
        }
        case 'distance': {
            return multiplier * (distanceFrom(context.origin, ta) - distanceFrom(context.origin, tb));
        }
        default: {
            return 0;
        }
    }
}

/**
 * Sort filter results by one or more columns. Returns a new sorted array
 * (the same one when there is nothing to sort by).
 *
 * @param results - Array of filter results to sort
 * @param sorts - Columns and directions; insertion order is the priority
 * @param getDeviation - Deviation of a trade, for the deal column (none: deals tie)
 * @param origin - Where the distance column measures from (default: spawn)
 * @returns The sorted results
 *
 * @example
 * sortResults(results, new Map([['result-amt', 'desc']])); // Sort by amount descending
 */
export function sortResults(
    results: readonly FilterResult[],
    sorts: ReadonlyMap<SortColumn, SortDirection>,
    getDeviation?: DeviationLookup,
    origin: DistanceOrigin = SPAWN_ORIGIN
): readonly FilterResult[] {
    if (sorts.size === 0) { return results; }
    const context: SortContext = { getDeviation, origin };
    const columns = [...sorts.entries()].map(([column, direction]) => ({ column, multiplier: direction === SORT.ASC ? 1 : -1 }));
    return results.toSorted((a, b) => {
        for (const { column, multiplier } of columns) {
            const cmp = compareByColumn(a, b, column, multiplier, context);
            if (cmp !== 0) { return cmp; }
        }
        return 0;
    });
}

/** A column's sort, and whether a click has already reversed it */
export interface ColumnSort {
    /** Its direction; undefined when the column is not sorted */
    readonly direction: SortDirection | undefined;
    readonly reversed: boolean;
}

/**
 * What a click on a column header does: an unsorted column sorts in its
 * natural direction (names A–Z, numbers high to low), a sorted one reverses,
 * and a reversed one stops sorting. The default Deal sort counts as sorted,
 * so the first click on it reverses it.
 *
 * @param column - Clicked column
 * @param current - Its sort before the click
 * @returns Its sort after the click
 *
 * @example
 * getNextColumnSort('dev', { direction: 'asc', reversed: false }); // { direction: 'desc', reversed: true }
 */
export function getNextColumnSort(column: SortColumn, current: ColumnSort): ColumnSort {
    if (current.direction === undefined) {
        const startsAscending = column === COLUMNS.COST_NAME || column === COLUMNS.RESULT_NAME;
        return { direction: startsAscending ? SORT.ASC : SORT.DESC, reversed: false };
    }
    if (current.reversed) { return { direction: undefined, reversed: false }; }
    return { direction: current.direction === SORT.ASC ? SORT.DESC : SORT.ASC, reversed: true };
}
