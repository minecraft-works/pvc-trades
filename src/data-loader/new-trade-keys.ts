/**
 * Which trades are new (ADR-034): the 🆕 highlight, the "New (24 h)" filter
 * and the dashboard all read this one set. Its sources:
 *
 * - **Server**: the history Worker's trades that appeared in the last 24
 *   hours (`/new-trades`), the same on every device and after every reload.
 * - **Local** (fallback, without a history Worker or while it fails): the
 *   trades missing from the browser's ~24-hour-old dashboard snapshot.
 * - **Appeared**: trades a refresh brought during this visit, shown at once
 *   rather than after the next hourly snapshot.
 *
 * The set is the server's (or else the local) keys plus the appeared ones.
 * Pure, so the rules are unit tested.
 *
 * @module data-loader/new-trade-keys
 */

/** The keys of the new trades, see {@link createNewTradeKeys} */
export interface NewTradeKeys {
    /** Keys of the trades shown as new; the same set until its contents change */
    readonly get: () => ReadonlySet<string>;
    /**
     * Add trades that appeared in a refresh during this visit
     * @param keys - Their keys
     * @returns Whether the set changed
     */
    readonly addAppeared: (keys: Iterable<string>) => boolean;
    /**
     * Set the trades new since the browser's snapshot (the fallback)
     * @param keys - Their keys
     * @returns Whether the set changed, so the rows need rendering again
     */
    readonly setLocal: (keys: Iterable<string>) => boolean;
    /**
     * Set the history Worker's new trades
     * @param keys - Their keys; undefined goes back to the local ones
     * @returns Whether the set changed, so the rows need rendering again
     */
    readonly setServer: (keys: Iterable<string> | undefined) => boolean;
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
 * newTrades.setServer(['100,64,200,World,Diamond,Emerald|1:1']);
 * newTrades.get().has('100,64,200,World,Diamond,Emerald|1:1'); // true
 */
export function createNewTradeKeys(): NewTradeKeys {
    const appeared = new Set<string>();
    let local = new Set<string>();
    let server: Set<string> | undefined;
    let combined: ReadonlySet<string> = new Set();

    /**
     * Combine the sources again
     * @returns Whether the set changed; an unchanged set stays the same object
     */
    function combine(): boolean {
        const next = new Set([...(server ?? local), ...appeared]);
        if (sameKeys(next, combined)) { return false; }
        combined = next;
        return true;
    }

    return {
        get: () => combined,
        addAppeared: (keys) => {
            for (const key of keys) { appeared.add(key); }
            return combine();
        },
        setLocal: (keys) => {
            local = new Set(keys);
            return combine();
        },
        setServer: (keys) => {
            server = keys && new Set(keys);
            return combine();
        },
    };
}