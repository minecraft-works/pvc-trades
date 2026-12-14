/**
 * Pairing codes (ADR-045) in the pairing directory's SQLite: the hash of each
 * code, the account it joins and when it expires. A code works once, and an
 * account has at most one: making a new one ends the previous.
 *
 * Wrong claims are counted across every caller: past
 * {@link CLAIM_FAILURE_BUDGET} in a {@link CLAIM_WINDOW_MS} window, every
 * claim is refused until the next window, so guessing is bounded however
 * many IP addresses share the work (ADR-045 section 7).
 *
 * @module workers/sync/pairing-store
 */

import type { SqlStorage } from './runtime.js';

const SCHEMAS = [
    'CREATE TABLE IF NOT EXISTS code (hash TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS claim_failure (id INTEGER PRIMARY KEY CHECK (id = 1), slot INTEGER NOT NULL, count INTEGER NOT NULL)',
];

/** Length of a window of the wrong-claim budget: a code's lifetime */
export const CLAIM_WINDOW_MS = 5 * 60_000;

/**
 * Wrong claims allowed per window from all callers together (ADR-045 section 7).
 * One network (an IPv4 address or an IPv6 /64) makes at most 50 in a window
 * (10 a minute), so locking pairing takes at least 20 networks at their limit;
 * guessing stays at most 1,000 tries per 5 minutes however many networks share it
 */
export const CLAIM_FAILURE_BUDGET = 1000;

/** What a claim found */
export type ClaimResult =
    | { readonly status: 'claimed'; readonly accountId: string }
    | { readonly status: 'unknown' }
    | { readonly status: 'locked' };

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
        for (const schema of SCHEMAS) { this.#sql.exec(schema); }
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
     * Use a code: it stops working whether or not it is still valid. While the
     * window's wrong claims are spent, every claim is refused and no code is used
     * @param hash - SHA-256 of the code
     * @returns The account it joins; `unknown` for an unknown or expired code; `locked` while refusing
     */
    claim(hash: string): ClaimResult {
        const now = this.#now();
        const slot = Math.floor(now / CLAIM_WINDOW_MS);
        if (this.#failures(slot) >= CLAIM_FAILURE_BUDGET) { return { status: 'locked' }; }
        const row = this.#sql.exec('SELECT account, expires FROM code WHERE hash = ?', hash).toArray()[0];
        if (row) { this.#sql.exec('DELETE FROM code WHERE hash = ?', hash); }
        const account = row?.['account'];
        if (row && Number(row['expires']) > now && typeof account === 'string') { return { status: 'claimed', accountId: account }; }
        this.#sql.exec(`INSERT INTO claim_failure (id, slot, count) VALUES (1, ?, 1)
            ON CONFLICT (id) DO UPDATE SET count = CASE WHEN claim_failure.slot = excluded.slot THEN claim_failure.count + 1 ELSE 1 END,
                slot = excluded.slot`, slot);
        return { status: 'unknown' };
    }

    /**
     * Wrong claims in a window
     * @param slot - The window's number
     * @returns How many
     */
    #failures(slot: number): number {
        const row = this.#sql.exec('SELECT count FROM claim_failure WHERE id = 1 AND slot = ?', slot).toArray()[0];
        return row ? Number(row['count']) : 0;
    }
}
