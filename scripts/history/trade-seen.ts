/**
 * New trades (ADR-034): record when each in-stock trade was first seen, so
 * the history Worker can list the trades that appeared in the last 24 hours
 * (`GET /new-trades`). Run by the hourly snapshot job; writes only the trades
 * that appeared or went since the previous run, never all of them.
 *
 * Trades are identified by `getTradeKey()` of the trades processed with the
 * app's own code from the same feed, so the keys equal the rows' `data-trade-key`.
 * @module scripts/history/trade-seen
 */

import { HISTORY_SNAPSHOT } from '../../src/constants/history-snapshot.js';
import { getTradeKey } from '../../src/trade-key.js';
import type { Trade } from '../../src/types.js';
import { type D1Client, type D1Statement, runStatements } from './d1-client.js';

/** The table this module writes, created by workers/history/migrations/0003_trade_seen.sql */
export const TRADE_SEEN_TABLE = 'trade_seen';

/** Options for {@link recordTrades} */
export interface RecordTradesOptions {
    readonly client: D1Client;
    /** All processed trades */
    readonly trades: readonly Trade[];
    /** Snapshot time, hour-aligned unix seconds */
    readonly ts: number;
    /** True when the model changed (or nothing was recorded yet): every trade that appears is baseline */
    readonly keyframe: boolean;
}

/** What {@link recordTrades} wrote */
export interface RecordTradesResult {
    /** Trades that appeared (new, back, or recorded as baseline) */
    readonly appeared: number;
    /** Trades that went (sold out or removed) */
    readonly gone: number;
    /** True when the appeared trades were recorded as baseline, not as new */
    readonly baseline: boolean;
    /** True when nothing was written because the feed had far fewer trades than recorded */
    readonly skipped: boolean;
    /** Keys of the trades in stock now */
    readonly inStock: number;
    /** Keys recorded as in stock before this run */
    readonly recorded: number;
}

/**
 * The keys of the trades in stock: only those count, as for the rows (out-of-stock trades are hidden)
 * @param trades - Processed trades
 * @returns Their keys
 */
export function inStockKeys(trades: readonly Trade[]): Set<string> {
    return new Set(trades.filter(trade => trade.stock > 0).map(trade => getTradeKey(trade)));
}

/**
 * The statements that run a statement for the keys in chunks, each chunk as one JSON parameter
 * @param sql - Statement: `?1` is the JSON array of keys, the other parameters follow
 * @param keys - Keys
 * @param parameters - Values for `?2`, `?3`, …
 * @returns One statement per chunk
 */
function chunkStatements(sql: string, keys: readonly string[], parameters: readonly number[]): D1Statement[] {
    const statements: D1Statement[] = [];
    for (let start = 0; start < keys.length; start += HISTORY_SNAPSHOT.ROWS_PER_STATEMENT) {
        statements.push({ sql, parameters: [JSON.stringify(keys.slice(start, start + HISTORY_SNAPSHOT.ROWS_PER_STATEMENT)), ...parameters] });
    }
    return statements;
}

/**
 * Whether the feed looks broken: far fewer trades in stock than recorded. A
 * smaller market that held for {@link HISTORY_SNAPSHOT.SHRINK_ACCEPT_RUNS}
 * snapshots in a row (a map reset, admin shops gone) is accepted, from the
 * in-stock counts of the snapshots before; so is any feed at a model change.
 * @param client - D1 client
 * @param counts - Keys in stock now and recorded as in stock, the snapshot time and keyframe
 * @param counts.current - Keys in stock now
 * @param counts.present - Keys recorded as in stock
 * @param counts.ts - Snapshot time
 * @param counts.keyframe - Whether the model changed
 * @returns True when nothing should be recorded this run
 */
async function feedLooksBroken(client: D1Client, counts: { current: number; present: number; ts: number; keyframe: boolean }): Promise<boolean> {
    const floor = counts.present * HISTORY_SNAPSHOT.MIN_PRESENT_SHARE;
    if (counts.keyframe || counts.current >= floor) { return false; }
    const before = HISTORY_SNAPSHOT.SHRINK_ACCEPT_RUNS - 1;
    // A seek in the snapshot primary key
    const rows = await client.query('SELECT trades FROM snapshot WHERE ts < ?1 ORDER BY ts DESC LIMIT ?2', [counts.ts, before]);
    const held = rows.length === before && rows.every(row => typeof row['trades'] === 'number' && row['trades'] < floor);
    return !held;
}

/**
 * Compare the trades in stock with the ones recorded as present and write
 * the difference: a new trade gets `first_seen` = `ts`; a trade back after
 * {@link HISTORY_SNAPSHOT.TRADE_RETURN_S} or more is new again, after a shorter
 * gap it keeps its first sighting; a trade that went gets `gone_at` = `ts`.
 *
 * When more than {@link HISTORY_SNAPSHOT.MAX_NEW_SHARE} of the trades appear at once
 * (the first run, or keys that changed) or the model changed, they are recorded as
 * baseline (`first_seen` 0): never new. The keys go in chunks, each its own
 * statement (several per request, see {@link runStatements}), so a baseline is noted in `trade_seen_state` first and cleared
 * last: a run that fails part-way leaves it, and the next run records the rest
 * as baseline too. Other runs need no such note: a retry finds what is left.
 *
 * A feed with fewer than {@link HISTORY_SNAPSHOT.MIN_PRESENT_SHARE} of the recorded
 * trades is not trusted (see {@link feedLooksBroken}): nothing is written. A rerun
 * in the same hour writes nothing.
 * @param options - Client, trades, snapshot time and keyframe
 * @returns What was written
 */
export async function recordTrades(options: RecordTradesOptions): Promise<RecordTradesResult> {
    const { client, ts, keyframe } = options;
    const current = inStockKeys(options.trades);
    // An index-only read of the present keys (trade_seen_present)
    const rows = await client.query('SELECT key FROM trade_seen WHERE gone_at IS NULL');
    const present = new Set(rows.map(row => row['key']).filter(key => typeof key === 'string'));
    const counts = { inStock: current.size, recorded: present.size };
    if (await feedLooksBroken(client, { current: current.size, present: present.size, ts, keyframe })) {
        return { ...counts, appeared: 0, gone: 0, baseline: false, skipped: true };
    }
    const appeared = [...current].filter(key => !present.has(key));
    const gone = [...present].filter(key => !current.has(key));
    const [state] = await client.query('SELECT baseline_ts FROM trade_seen_state WHERE id = 1');
    const unfinished = state !== undefined;
    const baseline = unfinished || keyframe || appeared.length > current.size * HISTORY_SNAPSHOT.MAX_NEW_SHARE;
    if (baseline && !unfinished && appeared.length > 0) {
        await client.query('INSERT OR REPLACE INTO trade_seen_state(id, baseline_ts) VALUES (1, ?1)', [ts]);
    }

    // A row that went is present again; its first sighting is reset when it was gone long enough
    // (`WHERE true`: SQLite needs it to tell the upsert from a join in `INSERT … SELECT`)
    await runStatements(client, [
        ...chunkStatements(`INSERT INTO trade_seen(key, first_seen) SELECT value, ?2 FROM json_each(?1) WHERE true
        ON CONFLICT(key) DO UPDATE SET gone_at = NULL,
            first_seen = CASE WHEN gone_at <= ?3 THEN excluded.first_seen ELSE first_seen END`,
        appeared, [baseline ? 0 : ts, ts - HISTORY_SNAPSHOT.TRADE_RETURN_S]),
        ...chunkStatements('UPDATE trade_seen SET gone_at = ?2 WHERE gone_at IS NULL AND key IN (SELECT value FROM json_each(?1))', gone, [ts]),
    ]);
    if (baseline && (unfinished || appeared.length > 0)) { await client.query('DELETE FROM trade_seen_state'); }
    return { ...counts, baseline, appeared: appeared.length, gone: gone.length, skipped: false };
}
