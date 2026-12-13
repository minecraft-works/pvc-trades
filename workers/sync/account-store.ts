/**
 * One account's data in its Durable Object's SQLite (ADR-045): the entries of
 * every collection with the revision that last changed them, deleted entries
 * (tombstones) for a while, and the devices with the hashes of their secrets.
 * Plain SQL over {@link SqlStorage}, so the tests run it on Node's SQLite.
 *
 * Merging is last write wins per entry, in the order the object receives the
 * operations; each `ops` message that changes something gets the next revision.
 *
 * @module workers/sync/account-store
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import type { SyncDevice } from '../../src/contracts/sync-devices.js';
import { COLLECTION_LIMITS, isDeletion, parseValue, SYNC_COLLECTIONS, type SyncCollection, type SyncEntry } from '../../src/contracts/sync-values.js';
import type { SqlStorage, SqlValue } from './runtime.js';

/**
 * Tables, created when the account starts (an object for an unknown id stays empty);
 * `entry.v` is the value's JSON, or '' for a deleted entry; `applied` holds the ids of each device's
 * last {@link APPLIED_KEPT} `ops` messages, so a message sent again is not applied twice
 */
const SCHEMA = [
    'CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
    `CREATE TABLE IF NOT EXISTS device (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        kind TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS applied (device TEXT NOT NULL, id INTEGER NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (device, id)) WITHOUT ROWID`,
    `CREATE TABLE IF NOT EXISTS entry (c TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, rev INTEGER NOT NULL,
        at INTEGER NOT NULL, PRIMARY KEY (c, k)) WITHOUT ROWID`,
    'CREATE INDEX IF NOT EXISTS entry_rev ON entry (rev)',
];

const DELETED = '';

/** Ids of applied messages kept per device: more than a device can have in flight when its connection drops */
const APPLIED_KEPT = 100;

/** A device's last use is written at most this often, to save writes */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

/** Why operations were refused */
export type ApplyError = 'invalid' | 'limit';

/** The outcome of {@link AccountStore.apply} */
export type ApplyResult =
    | { readonly ok: true; readonly rev: number; readonly entries: readonly SyncEntry[] }
    | { readonly ok: false; readonly code: ApplyError };

/** A new device */
export interface NewDevice {
    readonly id: string;
    /** SHA-256 of its secret */
    readonly hash: string;
    readonly name: string;
    readonly kind: SyncDevice['kind'];
}

/** Changes for a device that has seen up to some revision */
export interface Changes {
    readonly rev: number;
    /** All entries (no deletions) because the device's revision is unknown here */
    readonly full: boolean;
    readonly entries: readonly SyncEntry[];
}

/** What the store needs */
export interface AccountStoreOptions {
    readonly sql: SqlStorage;
    readonly transaction: <T>(work: () => T) => T;
    readonly now: () => number;
}

/** Thrown inside a transaction to roll it back */
class LimitExceeded extends Error {}

/**
 * A value read from SQLite as a number
 * @param value - Column value
 * @returns The number, or 0
 */
function toNumber(value: SqlValue | undefined): number {
    if (typeof value === 'number') { return value; }
    return typeof value === 'string' ? Number(value) : 0;
}

/**
 * A value read from SQLite as text
 * @param value - Column value
 * @returns The text, or '' for anything else
 */
function toText(value: SqlValue | undefined): string {
    return typeof value === 'string' ? value : '';
}

/**
 * Entries as the protocol sends them
 * @param rows - Rows with `c`, `k` and `v`
 * @returns The entries; a deleted one without `v`
 */
function toEntries(rows: readonly Readonly<Record<string, SqlValue>>[]): SyncEntry[] {
    return rows.flatMap((row) => {
        const c = SYNC_COLLECTIONS.find(collection => collection === row['c']);
        if (c === undefined) { return []; }
        const k = toText(row['k']);
        const value = toText(row['v']);
        return [value === DELETED ? { c, k } : { c, k, v: JSON.parse(value) as unknown }];
    });
}

/** An operation ready to write: the value's JSON, or '' to delete */
interface NormalizedOp {
    readonly c: SyncCollection;
    readonly k: string;
    readonly json: string;
}

/**
 * Validate operations and keep the last one per entry
 * @param ops - Operations as received
 * @returns The operations to write, or undefined when one is invalid
 */
function normalizeOps(ops: readonly SyncEntry[]): readonly NormalizedOp[] | undefined {
    const normalized = ops.map((op): NormalizedOp | undefined => {
        if (isDeletion(op)) { return { c: op.c, k: op.k, json: DELETED }; }
        const value = parseValue(op.c, op.k, op.v);
        return value === undefined ? undefined : { c: op.c, k: op.k, json: JSON.stringify(value) };
    });
    if (normalized.includes(undefined)) { return undefined; }
    const valid = normalized.filter(op => op !== undefined);
    return [...new Map(valid.map(op => [`${op.c}\n${op.k}`, op])).values()];
}

/** The data of one account */
export class AccountStore {
    readonly #sql: SqlStorage;
    readonly #transaction: AccountStoreOptions['transaction'];
    readonly #now: () => number;

    /**
     * Use an account's SQL storage
     * @param options - SQL storage, transactions and clock
     */
    constructor(options: AccountStoreOptions) {
        this.#sql = options.sql;
        this.#transaction = options.transaction;
        this.#now = options.now;
    }

    /**
     * Start the account, creating its tables
     * @param accountId - Its id, kept to check tokens
     * @returns False when it exists already
     */
    init(accountId: string): boolean {
        if (this.accountId() !== undefined) { return false; }
        for (const statement of SCHEMA) { this.#sql.exec(statement); }
        this.#setMeta('account', accountId);
        this.#setMeta('active', String(this.#now()));
        return true;
    }

    /**
     * The account's id
     * @returns The id, or undefined before {@link init} (every other method needs an account)
     */
    accountId(): string | undefined {
        const hasTables = this.#sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0;
        return hasTables ? this.#meta('account') : undefined;
    }

    /**
     * The ids of a device's last applied `ops` messages
     * @param deviceId - Device
     * @returns Ids, at most {@link APPLIED_KEPT}
     */
    appliedIds(deviceId: string): number[] {
        const rows = this.#sql.exec('SELECT id FROM applied WHERE device = ?', deviceId).toArray();
        return rows.map(row => toNumber(row['id']));
    }

    /**
     * The revision of the last change
     * @returns Revision, 0 before any change
     */
    revision(): number {
        return Number(this.#meta('rev') ?? 0);
    }

    /**
     * Add a device
     * @param device - Id, secret hash, name and kind
     * @returns False when the account has the most devices it may have
     */
    addDevice(device: NewDevice): boolean {
        const count = toNumber(this.#sql.exec('SELECT count(*) AS n FROM device').toArray()[0]?.['n']);
        if (count >= SYNC_LIMITS.MAX_DEVICES) { return false; }
        const now = this.#now();
        this.#sql.exec('INSERT INTO device (id, hash, name, kind, created, seen) VALUES (?, ?, ?, ?, ?, ?)',
            device.id, device.hash, device.name, device.kind, now, now);
        this.#setMeta('active', String(now));
        return true;
    }

    /**
     * Find a device by the hash of its secret, and note that it was used
     * @param hash - SHA-256 of the secret
     * @returns The device's id, or undefined
     */
    authenticate(hash: string): string | undefined {
        const row = this.#sql.exec('SELECT id, seen FROM device WHERE hash = ?', hash).toArray()[0];
        if (!row) { return undefined; }
        const id = toText(row['id']);
        const now = this.#now();
        if (now - toNumber(row['seen']) >= TOUCH_INTERVAL_MS) {
            this.#sql.exec('UPDATE device SET seen = ? WHERE id = ?', now, id);
            this.#setMeta('active', String(now));
        }
        return id;
    }

    /**
     * The devices, oldest first
     * @returns Devices without their hashes
     */
    devices(): SyncDevice[] {
        const rows = this.#sql.exec('SELECT id, name, kind, created, seen FROM device ORDER BY created, id').toArray();
        return rows.map(row => ({
            id: toText(row['id']),
            name: toText(row['name']),
            kind: row['kind'] === 'mod' ? 'mod' : 'web',
            created: toNumber(row['created']),
            seen: toNumber(row['seen']),
        }));
    }

    /**
     * Remove a device: its token stops working
     * @param id - Device id
     * @returns False when there was no such device
     */
    removeDevice(id: string): boolean {
        const exists = this.#sql.exec('SELECT 1 FROM device WHERE id = ?', id).toArray().length > 0;
        if (exists) {
            this.#sql.exec('DELETE FROM device WHERE id = ?', id);
            this.#sql.exec('DELETE FROM applied WHERE device = ?', id);
        }
        return exists;
    }

    /**
     * Apply a device's operations: all of them or, when one is invalid or a collection would hold too many entries, none.
     * A message whose id the device used before was applied before: it changes nothing.
     * @param ops - Operations; for one entry the last counts
     * @param message - The device and the message's id
     * @param message.deviceId - The device that sent it
     * @param message.id - The message's id, unique per device
     * @returns The new revision and the entries that changed (none when nothing did), or why they were refused
     */
    apply(ops: readonly SyncEntry[], message: { readonly deviceId: string; readonly id: number }): ApplyResult {
        const seen = this.#sql.exec('SELECT 1 FROM applied WHERE device = ? AND id = ?', message.deviceId, message.id).toArray().length > 0;
        if (seen) { return { ok: true, rev: this.revision(), entries: [] }; }
        const normalized = normalizeOps(ops);
        if (!normalized) { return { ok: false, code: 'invalid' }; }
        try {
            return this.#transaction(() => {
                const result = this.#write(normalized);
                this.#sql.exec('INSERT INTO applied (device, id, at) VALUES (?, ?, ?)', message.deviceId, message.id, this.#now());
                this.#sql.exec(`DELETE FROM applied WHERE device = ?1 AND id NOT IN
                    (SELECT id FROM applied WHERE device = ?1 ORDER BY at DESC, id DESC LIMIT ?2)`, message.deviceId, APPLIED_KEPT);
                return result;
            });
        } catch (error) {
            if (error instanceof LimitExceeded) { return { ok: false, code: 'limit' }; }
            throw error;
        }
    }

    /**
     * The changes a device hasn't seen
     * @param since - The revision it has seen, if it has seen any
     * @returns Entries changed after `since` (deletions included), or all entries when `since` is unknown or too old
     */
    changesSince(since: number | undefined): Changes {
        const rev = this.revision();
        const pruned = Number(this.#meta('pruned') ?? 0);
        if (since === undefined || since < pruned || since > rev) {
            const rows = this.#sql.exec('SELECT c, k, v FROM entry WHERE v <> ? ORDER BY rev', DELETED).toArray();
            return { rev, full: true, entries: toEntries(rows) };
        }
        const rows = this.#sql.exec('SELECT c, k, v FROM entry WHERE rev > ? ORDER BY rev', since).toArray();
        return { rev, full: false, entries: toEntries(rows) };
    }

    /** Forget deletions older than {@link SYNC_LIMITS.TOMBSTONE_TTL_MS}; a device that saw less gets all entries */
    prune(): void {
        const cutoff = this.#now() - SYNC_LIMITS.TOMBSTONE_TTL_MS;
        const row = this.#sql.exec('SELECT max(rev) AS rev FROM entry WHERE v = ? AND at < ?', DELETED, cutoff).toArray()[0];
        const rev = row?.['rev'];
        if (typeof rev !== 'number') { return; }
        this.#sql.exec('DELETE FROM entry WHERE v = ? AND at < ?', DELETED, cutoff);
        this.#setMeta('pruned', String(Math.max(rev, Number(this.#meta('pruned') ?? 0))));
    }

    /**
     * Whether nobody used the account for {@link SYNC_LIMITS.ACCOUNT_TTL_MS}
     * @returns True to delete it
     */
    isExpired(): boolean {
        const active = this.#meta('active');
        return active !== undefined && this.#now() - Number(active) > SYNC_LIMITS.ACCOUNT_TTL_MS;
    }

    #write(ops: readonly NormalizedOp[]): ApplyResult {
        const now = this.#now();
        const changed = ops.filter(({ c, k, json }) => {
            const current = this.#sql.exec('SELECT v FROM entry WHERE c = ? AND k = ?', c, k).toArray()[0]?.['v'];
            return json === DELETED ? current !== undefined && current !== DELETED : current !== json;
        });
        if (changed.length === 0) { return { ok: true, rev: this.revision(), entries: [] }; }
        const rev = this.revision() + 1;
        for (const { c, k, json } of changed) {
            this.#sql.exec(`INSERT INTO entry (c, k, v, rev, at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (c, k) DO UPDATE SET v = excluded.v, rev = excluded.rev, at = excluded.at`, c, k, json, rev, now);
        }
        for (const collection of new Set(changed.map(({ c }) => c))) {
            const count = toNumber(this.#sql.exec('SELECT count(*) AS n FROM entry WHERE c = ? AND v <> ?', collection, DELETED).toArray()[0]?.['n']);
            if (count > COLLECTION_LIMITS[collection]) { throw new LimitExceeded(collection); }
        }
        this.#setMeta('rev', String(rev));
        const entries = changed.map(({ c, k, json }) => (json === DELETED ? { c, k } : { c, k, v: JSON.parse(json) as unknown }));
        return { ok: true, rev, entries };
    }

    #meta(name: string): string | undefined {
        const value = this.#sql.exec('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.['value'];
        return typeof value === 'string' ? value : undefined;
    }

    #setMeta(name: string, value: string): void {
        this.#sql.exec('INSERT INTO meta (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', name, value);
    }
}
