/**
 * The devices of one account in its Durable Object's SQLite (ADR-045): each
 * with the SHA-256 of its secret (never the secret), its name and kind, when
 * it was added and last used.
 *
 * @module workers/sync/account-devices
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import type { SyncDevice } from '../../src/contracts/sync-devices.js';
import type { SqlStorage } from './runtime.js';
import { toNumber, toText } from './sql-rows.js';

/** The device table */
export const DEVICE_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS device (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        kind TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL)`,
];

/** A device's last use is written at most this often, to save writes */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

/** A new device */
export interface NewDevice {
    readonly id: string;
    /** SHA-256 of its secret */
    readonly hash: string;
    readonly name: string;
    readonly kind: SyncDevice['kind'];
}

/** The device table of one account */
export class DeviceTable {
    readonly #sql: SqlStorage;

    /**
     * Use an account's SQL storage
     * @param sql - Its storage, the tables created
     */
    constructor(sql: SqlStorage) {
        this.#sql = sql;
    }

    /**
     * Add a device
     * @param device - Id, secret hash, name and kind
     * @param now - Current time (ms since the epoch)
     * @returns False when the account has the most devices it may have
     */
    add(device: NewDevice, now: number): boolean {
        const count = toNumber(this.#sql.exec('SELECT count(*) AS n FROM device').toArray()[0]?.['n']);
        if (count >= SYNC_LIMITS.MAX_DEVICES) { return false; }
        this.#sql.exec('INSERT INTO device (id, hash, name, kind, created, seen) VALUES (?, ?, ?, ?, ?, ?)',
            device.id, device.hash, device.name, device.kind, now, now);
        return true;
    }

    /**
     * Find a device by the hash of its secret, and note that it was used (at most hourly)
     * @param hash - SHA-256 of the secret
     * @param now - Current time (ms since the epoch)
     * @returns The device's id and whether its last use was written, or undefined
     */
    authenticate(hash: string, now: number): { readonly id: string; readonly touched: boolean } | undefined {
        const row = this.#sql.exec('SELECT id, seen FROM device WHERE hash = ?', hash).toArray()[0];
        if (!row) { return undefined; }
        const id = toText(row['id']);
        const touched = now - toNumber(row['seen']) >= TOUCH_INTERVAL_MS;
        if (touched) { this.#sql.exec('UPDATE device SET seen = ? WHERE id = ?', now, id); }
        return { id, touched };
    }

    /**
     * The devices, oldest first
     * @returns Devices without their hashes
     */
    list(): SyncDevice[] {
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
    remove(id: string): boolean {
        const exists = this.#sql.exec('SELECT 1 FROM device WHERE id = ?', id).toArray().length > 0;
        if (exists) { this.#sql.exec('DELETE FROM device WHERE id = ?', id); }
        return exists;
    }
}
