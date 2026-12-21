/**
 * The entries of one account's collections in its Durable Object's SQLite
 * (ADR-045): each with the revision that last changed it, a deleted one kept
 * as a tombstone (`v` '') for a while so other devices learn of it.
 * Operations are validated and merged here; account-store.ts runs them in a
 * transaction and keeps the revision.
 *
 * @module workers/sync/account-entries
 */

import { COLLECTION_LIMITS, isDeletion, isSyncCollection, parseValue, type SyncCollection, type SyncEntry } from '../../src/contracts/sync-values.js';
import type { SqlStorage, SqlValue } from './runtime.js';
import { toNumber, toText } from './sql-rows.js';

/** `entry.v` of a deleted entry */
const DELETED = '';

/** The entry table; `v` is the value's JSON, or {@link DELETED} */
export const ENTRY_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS entry (c TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, rev INTEGER NOT NULL,
        at INTEGER NOT NULL, PRIMARY KEY (c, k)) WITHOUT ROWID`,
    'CREATE INDEX IF NOT EXISTS entry_rev ON entry (rev)',
];

/** An operation ready to write: the value's JSON, or '' to delete */
export interface NormalizedOp {
    readonly c: SyncCollection;
    readonly k: string;
    readonly json: string;
}

/**
 * Validate operations and keep the last one per entry
 * @param ops - Operations as received
 * @returns The operations to write, or undefined when one is invalid
 */
export function normalizeOps(ops: readonly SyncEntry[]): readonly NormalizedOp[] | undefined {
    const normalized = ops.map((op): NormalizedOp | undefined => {
        if (isDeletion(op)) { return { c: op.c, k: op.k, json: DELETED }; }
        const value = parseValue(op.c, op.k, op.v);
        return value === undefined ? undefined : { c: op.c, k: op.k, json: JSON.stringify(value) };
    });
    if (normalized.includes(undefined)) { return undefined; }
    const valid = normalized.filter(op => op !== undefined);
    return [...new Map(valid.map(op => [`${op.c}\n${op.k}`, op])).values()];
}

/**
 * A stop ticked off is bought: it leaves the cart. A `progress` entry set by
 * any device (the game mod at a shop, the web) becomes the deletion of its
 * cart entry and of itself, so every device's cart says the same at once
 * (docs/sync-protocol.md). Other operations pass as they are; for one entry
 * the last counts
 * @param ops - Normalized operations
 * @returns The operations to write, and the deletions the sender must be told (it set the progress entry itself)
 */
export function buyTickedOff(ops: readonly NormalizedOp[]): { readonly ops: readonly NormalizedOp[]; readonly echo: readonly NormalizedOp[] } {
    const buy = (op: NormalizedOp): NormalizedOp[] => [{ c: 'cart', k: op.k, json: DELETED }, { c: 'progress', k: op.k, json: DELETED }];
    const isTick = (op: NormalizedOp): boolean => op.c === 'progress' && op.json !== DELETED;
    const expanded = ops.flatMap(op => isTick(op) ? buy(op) : [op]);
    const last = (list: readonly NormalizedOp[]): NormalizedOp[] => [...new Map(list.map(op => [`${op.c}\n${op.k}`, op])).values()];
    return { ops: last(expanded), echo: last(ops.filter(op => isTick(op)).flatMap(op => buy(op))) };
}

/**
 * Entries as the protocol sends them; rows of a collection this version doesn't know are left out
 * @param rows - Rows with `c`, `k` and `v`
 * @returns The entries; a deleted one without `v`
 */
export function toEntries(rows: readonly Readonly<Record<string, SqlValue>>[]): SyncEntry[] {
    return rows.flatMap((row) => {
        const c = toText(row['c']);
        if (!isSyncCollection(c)) { return []; }
        const k = toText(row['k']);
        const value = toText(row['v']);
        return [value === DELETED ? { c, k } : { c, k, v: JSON.parse(value) as unknown }];
    });
}

/**
 * Written operations as the entries other devices are sent
 * @param ops - Operations that changed something
 * @returns Entries; a deletion without `v`
 */
export function opsAsEntries(ops: readonly NormalizedOp[]): SyncEntry[] {
    return ops.map(({ c, k, json }) => (json === DELETED ? { c, k } : { c, k, v: JSON.parse(json) as unknown }));
}

/** The entry table of one account */
export class EntryTable {
    readonly #sql: SqlStorage;

    /**
     * Use an account's SQL storage
     * @param sql - Its storage, the tables created
     */
    constructor(sql: SqlStorage) {
        this.#sql = sql;
    }

    /**
     * The operations that change something
     * @param ops - Normalized operations
     * @returns Those that set a different value, or delete an entry that is there
     */
    changing(ops: readonly NormalizedOp[]): NormalizedOp[] {
        return ops.filter(({ c, k, json }) => {
            const current = this.#sql.exec('SELECT v FROM entry WHERE c = ? AND k = ?', c, k).toArray()[0]?.['v'];
            return json === DELETED ? current !== undefined && current !== DELETED : current !== json;
        });
    }

    /**
     * Write operations at a revision
     * @param ops - Operations that change something
     * @param stamp - The revision and the time
     * @param stamp.rev - Their revision
     * @param stamp.now - Current time (ms since the epoch)
     */
    write(ops: readonly NormalizedOp[], stamp: { readonly rev: number; readonly now: number }): void {
        for (const { c, k, json } of ops) {
            this.#sql.exec(`INSERT INTO entry (c, k, v, rev, at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (c, k) DO UPDATE SET v = excluded.v, rev = excluded.rev, at = excluded.at`, c, k, json, stamp.rev, stamp.now);
        }
    }

    /**
     * The collections among these that hold more entries than they may
     * @param collections - Collections just written
     * @returns The first one over its limit, or undefined
     */
    overLimit(collections: Iterable<SyncCollection>): SyncCollection | undefined {
        for (const collection of collections) {
            const count = toNumber(this.#sql.exec('SELECT count(*) AS n FROM entry WHERE c = ? AND v <> ?', collection, DELETED).toArray()[0]?.['n']);
            if (count > COLLECTION_LIMITS[collection]) { return collection; }
        }
        return undefined;
    }

    /**
     * Every entry that is there, oldest change first
     * @returns Entries without deletions
     */
    all(): SyncEntry[] {
        return toEntries(this.#sql.exec('SELECT c, k, v FROM entry WHERE v <> ? ORDER BY rev', DELETED).toArray());
    }

    /**
     * The entries changed after a revision
     * @param rev - The revision a device has seen
     * @returns Entries, deletions included, oldest change first
     */
    since(rev: number): SyncEntry[] {
        return toEntries(this.#sql.exec('SELECT c, k, v FROM entry WHERE rev > ? ORDER BY rev', rev).toArray());
    }

    /**
     * Forget deletions made before a time
     * @param cutoff - Time (ms since the epoch)
     * @returns The newest revision forgotten, or undefined when none was
     */
    pruneDeleted(cutoff: number): number | undefined {
        const rev = this.#sql.exec('SELECT max(rev) AS rev FROM entry WHERE v = ? AND at < ?', DELETED, cutoff).toArray()[0]?.['rev'];
        if (typeof rev !== 'number') { return undefined; }
        this.#sql.exec('DELETE FROM entry WHERE v = ? AND at < ?', DELETED, cutoff);
        return rev;
    }
}
