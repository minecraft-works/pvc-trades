/**
 * Pairing codes (ADR-045) in the pairing directory's SQLite: the hash of each
 * code, the account it joins and when it expires. A code works once, and an
 * account has at most one: making a new one ends the previous.
 *
 * @module workers/sync/pairing-store
 */

import type { SqlStorage } from './runtime.js';

const SCHEMA = 'CREATE TABLE IF NOT EXISTS code (hash TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL)';

/** The pairing codes of all accounts */
export class PairingStore {
    readonly #sql: SqlStorage;
    readonly #now: () => number;

    /**
     * Create the table if needed
     * @param sql - SQL storage
     * @param now - Clock
     */
    constructor(sql: SqlStorage, now: () => number) {
        this.#sql = sql;
        this.#now = now;
        this.#sql.exec(SCHEMA);
    }

    /**
     * Keep a new code for an account, ending its previous one and dropping expired codes
     * @param accountId - Account the code joins
     * @param hash - SHA-256 of the code
     * @param expires - When it stops working (ms since the epoch)
     */
    add(accountId: string, hash: string, expires: number): void {
        this.#sql.exec('DELETE FROM code WHERE account = ? OR expires <= ?', accountId, this.#now());
        this.#sql.exec('INSERT INTO code (hash, account, expires) VALUES (?, ?, ?)', hash, accountId, expires);
    }

    /**
     * Use a code: it stops working whether or not it is still valid
     * @param hash - SHA-256 of the code
     * @returns The account it joins, or undefined for an unknown or expired code
     */
    claim(hash: string): string | undefined {
        const row = this.#sql.exec('SELECT account, expires FROM code WHERE hash = ?', hash).toArray()[0];
        if (!row) { return undefined; }
        this.#sql.exec('DELETE FROM code WHERE hash = ?', hash);
        const account = row['account'];
        return Number(row['expires']) > this.#now() && typeof account === 'string' ? account : undefined;
    }
}
