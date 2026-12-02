/**
 * Which trades are new (ADR-034): the 🆕 highlight, the "New (24 h)" filter
 * and the dashboard all read this one set. Its sources:
 *
 * - **Server**: the history Worker's trades that appeared in the last 24
 *   hours (`/new-trades`), the same on every device and after every reload.
 * - **Local** (fallback, without a history Worker or while it fails): the
 *   trades missing from the browser's ~24-hour-old dashboard snapshot.
 * - **Appeared**: trades a refresh brought during this visit, shown at once
 *   rather than after the next hourly snapshot. Each is dropped once a server
 *   answer covers it (it is then in the server's keys while new), and in any
 *   case after {@link NEW_TRADES.MAX_AGE_MS} (24 hours, for a long-open tab).
 *
 * The set is the server's (or else the local) keys plus the appeared ones.
 * Pure, so the rules are unit tested.
 *
 * @module data-loader/new-trade-keys
 */

import { NEW_TRADES } from '../constants.js';

/** The history Worker's new trades of one snapshot */
export interface ServerNewTrades {
    /** Keys of the trades it lists */
    readonly keys: Iterable<string>;
    /** Trades that appeared in this visit up to this time (client clock, ms) were in its snapshot */
    readonly coveredBefore: number;
}

/** The keys of the new trades, see {@link createNewTradeKeys} */
export interface NewTradeKeys {
    /** Keys of the trades shown as new; the same set until its contents change */
    readonly get: () => ReadonlySet<string>;
    /**
     * Add trades that appeared in a refresh during this visit
     * @param keys - Their keys
     * @param now - Current time (ms)
     * @returns Whether the set changed
     */
    readonly addAppeared: (keys: Iterable<string>, now: number) => boolean;
    /**
     * Drop the trades that appeared in this visit more than 24 hours ago
     * @param now - Current time (ms)
     * @returns Whether the set changed, so the rows need rendering again
     */
    readonly expire: (now: number) => boolean;
    /**
     * Set the trades new since the browser's snapshot (the fallback)
     * @param keys - Their keys
     * @returns Whether the set changed, so the rows need rendering again
     */
    readonly setLocal: (keys: Iterable<string>) => boolean;
    /**
     * Set the history Worker's new trades, dropping the appeared trades its snapshot covers
     * @param update - Its keys and what it covers; undefined goes back to the local ones
     * @returns Whether the set changed, so the rows need rendering again
     */
    readonly setServer: (update: ServerNewTrades | undefined) => boolean;
}

/**
 * Whether two sets hold the same keys
 * @param a - A set
 * @param b - Another set
 * @returns True when they are equal
 */
function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every(key => b.has(key));
}

/**
 * Create the empty set of new trades for one visit
 * @returns The set and its sources
 *
 * @example
 * const newTrades = createNewTradeKeys();
 * newTrades.setServer({ keys: ['100,64,200,World,Diamond,Emerald|1:1'], coveredBefore: Date.now() - 3_600_000 });
 * newTrades.get().has('100,64,200,World,Diamond,Emerald|1:1'); // true
 */
export function createNewTradeKeys(): NewTradeKeys {
    /** Key → when it appeared (ms) */
    const appeared = new Map<string, number>();
    let local = new Set<string>();
    let server: Set<string> | undefined;
    let combined: ReadonlySet<string> = new Set();

    /**
     * Combine the sources again
     * @returns Whether the set changed; an unchanged set stays the same object
     */
    function combine(): boolean {
        const next = new Set([...(server ?? local), ...appeared.keys()]);
        if (sameKeys(next, combined)) { return false; }
        combined = next;
        return true;
    }

    /**
     * Drop the appeared trades up to a time
     * @param time - Appeared at or before this (ms)
     */
    function dropAppeared(time: number): void {
        for (const [key, at] of appeared) {
            if (at <= time) { appeared.delete(key); }
        }
    }

    return {
        get: () => combined,
        addAppeared: (keys, now) => {
            for (const key of keys) {
                if (!appeared.has(key)) { appeared.set(key, now); }
            }
            return combine();
        },
        expire: (now) => {
            dropAppeared(now - NEW_TRADES.MAX_AGE_MS);
            return combine();
        },
        setLocal: (keys) => {
            local = new Set(keys);
            return combine();
        },
        setServer: (update) => {
            server = update && new Set(update.keys);
            if (update) { dropAppeared(update.coveredBefore); }
            return combine();
        },
    };
}