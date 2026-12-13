/**
 * The result table's sort (pure): the columns it sorts by, the primary
 * first, and what a click on a column header does to them
 * (`getNextColumnSort`, sort-results.ts).
 *
 * @module search/sort-state
 */

import { SORT } from '../constants.js';
import type { SortColumn, SortDirection } from '../types.js';
import { getNextColumnSort } from './sort-results.js';

/** The columns the results sort by, and the clicks on them */
export interface SortState {
    /** Columns and directions, the primary first; the same map as it changes */
    readonly sorts: ReadonlyMap<SortColumn, SortDirection>;
    /**
     * A click on a column: it sorts by it first, reverses it, or stops
     * sorting by it after it was reversed
     */
    readonly clickColumn: (column: SortColumn) => void;
}

/**
 * The sort of a new search: by deviation, best deals first
 * @returns Sort state
 *
 * @example
 * const sort = createSortState();
 * sort.clickColumn('distance');
 * [...sort.sorts.keys()]; // ['distance', 'dev']
 */
export function createSortState(): SortState {
    const sorts = new Map<SortColumn, SortDirection>([['dev', SORT.ASC]]);
    // Columns a click has reversed: the next click on one stops sorting by it
    const reversed = new Set<SortColumn>();

    const promote = (column: SortColumn, direction: SortDirection): void => {
        const previous = [...sorts.entries()].filter(([sorted]) => sorted !== column);
        sorts.clear();
        sorts.set(column, direction);
        for (const [previousColumn, previousDirection] of previous) { sorts.set(previousColumn, previousDirection); }
    };

    const clickColumn = (column: SortColumn): void => {
        const next = getNextColumnSort(column, { direction: sorts.get(column), reversed: reversed.has(column) });
        if (next.direction === undefined) {
            sorts.delete(column);
        } else {
            promote(column, next.direction);
        }
        if (next.reversed) {
            reversed.add(column);
        } else {
            reversed.delete(column);
        }
    };

    return { sorts, clickColumn };
}
