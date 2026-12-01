/**
 * `GET /new-trades` of the history Worker (ADR-034): the trades that appeared
 * in the 24 hours up to the latest snapshot and are still in stock, for the 🆕
 * highlight, the "New (24 h)" filter and the dashboard. The snapshot job
 * records when each trade was first seen (`trade_seen`, written only for the
 * trades that appeared or went; scripts/history/trade-seen.ts).
 *
 * → `{ since, to, keys: [<trade key>, …] }`: `to` is the latest snapshot (0
 * without one), `since` = `to` − 24 hours; a key is listed when its first
 * sighting is after `since` and at most `to`. Keys are `getTradeKey()` of the
 * app (src/trade-key.ts), the rows' `data-trade-key`, sorted.
 */

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface NewTradesDatabase {
    prepare: (query: string) => {
        bind: (...values: readonly number[]) => {
            all: () => Promise<{ results: readonly Record<string, unknown>[] }>;
            run: () => Promise<unknown>;
        };
    };
}

/** How far back a trade counts as new: 24 hours */
const NEW_TRADE_WINDOW_S = 86_400;

/** Rows of trades that went longer ago than this are deleted (they count as new again when back anyway) */
const GONE_RETENTION_S = 30 * NEW_TRADE_WINDOW_S;

/** Most rows one retention run deletes, so its writes stay bounded (a day's churn is far less) */
const MAX_DELETES_PER_RUN = 10_000;

/**
 * Cache lifetime of `/new-trades`: as `/trends`, so a new snapshot reaches the
 * rows within minutes (the client fetches again soon after each snapshot)
 */
export const NEW_TRADES_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';

/** Body of a `/new-trades` answer */
export interface NewTradesBody {
    /** Start of the window (exclusive), unix seconds; 0 without a snapshot */
    readonly since: number;
    /** The latest snapshot, unix seconds; 0 without one */
    readonly to: number;
    /** Keys of the trades first seen in the window and still in stock, sorted */
    readonly keys: readonly string[];
}

/**
 * The present trades first seen in the window: one range of the partial,
 * covering index `trade_seen_present` (a single lower bound to seek to).
 * ?1 start (exclusive), ?2 latest snapshot. The upper bound leaves out the
 * trades of a snapshot run that has not finished (its snapshot row is written last).
 */
const NEW_TRADES_QUERY = `SELECT key FROM trade_seen
    WHERE gone_at IS NULL AND first_seen > ?1 AND first_seen <= ?2 ORDER BY key`;

/** The latest answer: an isolate answers repeats for the same snapshot without reading D1 again */
let cachedNewTrades: NewTradesBody | undefined;

/**
 * The trades that appeared in the 24 hours up to the latest snapshot
 * @param database - Database
 * @param window - The latest snapshot of the current model
 * @param window.to - Its time, unix seconds; 0 without one
 * @returns The answer's body
 */
export async function loadNewTrades(database: NewTradesDatabase, window: { readonly to: number }): Promise<NewTradesBody> {
    const { to } = window;
    if (to === 0) { return { since: 0, to: 0, keys: [] }; }
    if (cachedNewTrades?.to === to) { return cachedNewTrades; }
    const since = to - NEW_TRADE_WINDOW_S;
    const { results } = await database.prepare(NEW_TRADES_QUERY).bind(since, to).all();
    const keys = results.map(row => row['key']).filter(key => typeof key === 'string');
    cachedNewTrades = { since, to, keys };
    return cachedNewTrades;
}

/**
 * Delete the rows of trades that went more than 30 days ago, at most
 * {@link MAX_DELETES_PER_RUN} per run. Reads the table once (no index on
 * `gone_at`: its writes would cost more than a daily scan of a few thousand rows).
 * @param database - Database
 * @param now - Current time in unix seconds
 */
export async function deleteGoneTrades(database: NewTradesDatabase, now: number): Promise<void> {
    await database.prepare(`DELETE FROM trade_seen WHERE key IN
        (SELECT key FROM trade_seen WHERE gone_at < ?1 LIMIT ?2)`).bind(now - GONE_RETENTION_S, MAX_DELETES_PER_RUN).run();
}
