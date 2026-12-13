/**
 * Columns of the Durable Objects' SQLite rows as typed values.
 *
 * @module workers/sync/sql-rows
 */

import type { SqlValue } from './runtime.js';

/**
 * A value read from SQLite as a number
 * @param value - Column value
 * @returns The number, or 0
 */
export function toNumber(value: SqlValue | undefined): number {
    if (typeof value === 'number') { return value; }
    return typeof value === 'string' ? Number(value) : 0;
}

/**
 * A value read from SQLite as text
 * @param value - Column value
 * @returns The text, or '' for anything else
 */
export function toText(value: SqlValue | undefined): string {
    return typeof value === 'string' ? value : '';
}
