/**
 * One account's data in its Durable Object's SQLite (ADR-045): the entries of
 * every collection (account-entries.ts), the devices with the hashes of their
 * secrets (account-devices.ts), the ids of the `ops` messages each device had
 * applied, and the account's own state (`meta`: its id, revision, last use).
 * Plain SQL over {@link SqlStorage}, so the tests run it on Node's SQLite.
 *
 * Merging is last write wins per entry, in the order the object receives the
 * operations; each `ops` message that changes something gets the next revision.
 * A stop ticked off (`progress`) is bought: its cart entry and the tick are
 * deleted at once (`buyTickedOff`).
 *
 * @module workers/sync/account-store
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import type { SyncDevice } from '../../src/contracts/sync-devices.js';
import type { SyncEntry } from '../../src/contracts/sync-values.js';
import { DEVICE_SCHEMA, DeviceTable, type NewDevice } from './account-devices.js';
import { buyTickedOff, ENTRY_SCHEMA, EntryTable, type NormalizedOp, normalizeOps, opsAsEntries } from './account-entries.js';
import type { SqlStorage } from './runtime.js';
import { toNumber } from './sql-rows.js';

/**
 * Tables, created when the account starts (an object for an unknown id stays empty); `applied` holds
 * the ids of each device's last {@link APPLIED_KEPT} `ops` messages, so a message sent again is not applied twice
 */
const SCHEMA = [
    'CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
    ...DEVICE_SCHEMA,
    `CREATE TABLE IF NOT EXISTS applied (device TEXT NOT NULL, id INTEGER NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (device, id)) WITHOUT ROWID`,
    ...ENTRY_SCHEMA,
];

/** Ids of applied messages kept per device: more than a device can have in flight when its connection drops */
const APPLIED_KEPT = 100;

/** Why operations were refused */
export type ApplyError = 'invalid' | 'limit';

/** The outcome of {@link AccountStore.apply} */
export type ApplyResult =
    | {
        readonly ok: true;
        readonly rev: number;
        /** The entries that changed: what the other devices are sent */
        readonly entries: readonly SyncEntry[];
        /** What the server made of the sender's own operations that it must be told (a ticked-off stop left the cart) */
        readonly echo: readonly SyncEntry[];
    }
    | { readonly ok: false; readonly code: ApplyError };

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

/** The data of one account */
export class AccountStore {
    readonly #sql: SqlStorage;
    readonly #transaction: AccountStoreOptions['transaction'];
    readonly #now: () => number;
    readonly #devices: DeviceTable;
    readonly #entries: EntryTable;

    /**
     * Use an account's SQL storage
     * @param options - SQL storage, transactions and clock
     */
    constructor(options: AccountStoreOptions) {
        this.#sql = options.sql;
        this.#transaction = options.transaction;
        this.#now = options.now;
        this.#devices = new DeviceTable(options.sql);
        this.#entries = new EntryTable(options.sql);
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
        const now = this.#now();
        if (!this.#devices.add(device, now)) { return false; }
        this.#setMeta('active', String(now));
        return true;
    }

    /**
     * Find a device by the hash of its secret, and note that it was used
     * @param hash - SHA-256 of the secret
     * @returns The device's id, or undefined
     */
    authenticate(hash: string): string | undefined {
        const now = this.#now();
        const device = this.#devices.authenticate(hash, now);
        if (device?.touched === true) { this.#setMeta('active', String(now)); }
        return device?.id;
    }

    /**
     * The devices, oldest first
     * @returns Devices without their hashes
     */
    devices(): SyncDevice[] {
        return this.#devices.list();
    }

    /**
     * Remove a device: its token stops working
     * @param id - Device id
     * @returns False when there was no such device
     */
    removeDevice(id: string): boolean {
        if (!this.#devices.remove(id)) { return false; }
        this.#sql.exec('DELETE FROM applied WHERE device = ?', id);
        return true;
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
        if (seen) { return { ok: true, rev: this.revision(), entries: [], echo: [] }; }
        const normalized = normalizeOps(ops);
        if (!normalized) { return { ok: false, code: 'invalid' }; }
        const bought = buyTickedOff(normalized);
        try {
            return this.#transaction(() => {
                const result = { ...this.#write(bought.ops), echo: opsAsEntries(bought.echo) };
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
            return { rev, full: true, entries: this.#entries.all() };
        }
        return { rev, full: false, entries: this.#entries.since(since) };
    }

    /** Forget deletions older than {@link SYNC_LIMITS.TOMBSTONE_TTL_MS}; a device that saw less gets all entries */
    prune(): void {
        const rev = this.#entries.pruneDeleted(this.#now() - SYNC_LIMITS.TOMBSTONE_TTL_MS);
        if (rev === undefined) { return; }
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

    #write(ops: readonly NormalizedOp[]): { readonly ok: true; readonly rev: number; readonly entries: readonly SyncEntry[] } {
        const changed = this.#entries.changing(ops);
        if (changed.length === 0) { return { ok: true, rev: this.revision(), entries: [] }; }
        const rev = this.revision() + 1;
        this.#entries.write(changed, { rev, now: this.#now() });
        const full = this.#entries.overLimit(new Set(changed.map(({ c }) => c)));
        if (full !== undefined) { throw new LimitExceeded(full); }
        this.#setMeta('rev', String(rev));
        return { rev, ok: true, entries: opsAsEntries(changed) };
    }

    #meta(name: string): string | undefined {
        const value = this.#sql.exec('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.['value'];
        return typeof value === 'string' ? value : undefined;
    }

    #setMeta(name: string, value: string): void {
        this.#sql.exec('INSERT INTO meta (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', name, value);
    }
}
