/**
 * Pure single-column sorting of search results.
 *
 * @module search/sort-results
 */

import { getOverworldDistanceFromOrigin } from '../routing/route-optimizer.js';
import { formatTradeCostNames, getTotalCostAmount } from '../trade-cost.js';
import type { FilterResult, SortColumn, SortDirection } from '../types.js';

/**
 * Sort filter results by a specified column and direction.
 * Returns a new sorted array.
 * 
 * @param results - Array of filter results to sort
 * @param column - Column to sort by ('result-amt', 'cost-name', 'stock', etc.)
 * @param direction - 'asc' or 'desc'
 * @returns A new sorted array
 * 
 * @example
 * const sorted = sortResults(results, 'result-amt', 'desc'); // Sort by amount descending
 */
export function sortResults(
    results: readonly FilterResult[],
    column: SortColumn,
    direction: SortDirection
): readonly FilterResult[] {
    const sortDirection = direction === 'asc' ? 1 : -1;

    return results.toSorted((a, b) => {
        const tradeA = a.trade;
        const tradeB = b.trade;
        let valueA: number;
        let valueB: number;

        switch (column) {
            case 'cost-amt': {
                valueA = getTotalCostAmount(tradeA);
                valueB = getTotalCostAmount(tradeB);
                break;
            }
            case 'cost-name': {
                return sortDirection * formatTradeCostNames(tradeA).localeCompare(formatTradeCostNames(tradeB));
            }
            case 'result-amt': {
                valueA = tradeA.resultAmount;
                valueB = tradeB.resultAmount;
                break;
            }
            case 'result-name': {
                return sortDirection * tradeA.resultName.localeCompare(tradeB.resultName);
            }
            case 'stock': {
                valueA = tradeA.displayStock;
                valueB = tradeB.displayStock;
                break;
            }
            case 'world': {
                return sortDirection * tradeA.world.localeCompare(tradeB.world);
            }
            case 'distance': {
                valueA = getOverworldDistanceFromOrigin(tradeA);
                valueB = getOverworldDistanceFromOrigin(tradeB);
                break;
            }
            default: {
                return 0;
            }
        }
        return sortDirection * (valueA - valueB);
    });
}
