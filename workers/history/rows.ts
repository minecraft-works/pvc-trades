/**
 * Reading D1 rows of the history database: typed columns, and runs of rows
 * that share a key.
 *
 * @module workers/history/rows
 */

/** A row as D1 returns it */
export type Row = Readonly<Record<string, unknown>>;

/**
 * A row's text column
 * @param row - Row
 * @param column - Column
 * @returns Its text, or '' when it isn't text
 */
export function text(row: Row, column: string): string {
    const value = row[column];
    return typeof value === 'string' ? value : '';
}

/**
 * A row's number column
 * @param row - Row
 * @param column - Column
 * @returns Its number, or undefined when it isn't a finite one
 */
export function numberOf(row: Row, column: string): number | undefined {
    const value = row[column];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Split a sorted list into runs of the same key
 * @param items - Items, sorted so equal keys are together
 * @param key - Key of an item
 * @returns The runs, in order
 */
export function runs<T>(items: readonly T[], key: (item: T) => string): readonly (readonly T[])[] {
    const starts = items.flatMap((item, index) => {
        const previous = items[index - 1];
        return previous === undefined || key(previous) !== key(item) ? [index] : [];
    });
    return starts.map((start, index) => items.slice(start, starts[index + 1] ?? items.length));
}
