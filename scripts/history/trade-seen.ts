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

import { HISTORY_SNAPSHOT } from '../../src/constants.js';
import { getTradeKey } from '../../src/trade-key.js';
import type { Trade } from '../../src/types.js';
import type { D1Client } from './d1-client.js';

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
 * Run a statement for the keys in chunks, each chunk as one JSON parameter
 * @param client - D1 client
 * @param sql - Statement: `?1` is the JSON array of keys, the other parameters follow
 * @param keys - Keys
 * @param parameters - Values for `?2`, `?3`, …
 */
async function forChunks(client: D1Client, sql: string, keys: readonly string[], parameters: readonly number[]): Promise<void> {
    for (let start = 0; start < keys.length; start += HISTORY_SNAPSHOT.ROWS_PER_STATEMENT) {
        await client.query(sql, [JSON.stringify(keys.slice(start, start + HISTORY_SNAPSHOT.ROWS_PER_STATEMENT)), ...parameters]);
    }
}

/**
 * Compare the trades in stock with the ones recorded as present and write
 * the difference: a new trade gets `first_seen` = `ts`; a trade back after
 * {@link HISTORY_SNAPSHOT.TRADE_RETURN_S} or more is new again, after a shorter
 * gap it keeps its first sighting; a trade that went gets `gone_at` = `ts`.
 * When more than {@link HISTORY_SNAPSHOT.MAX_NEW_SHARE} of the trades appear at once
 * (the first run, or keys that changed) or the model changed, they are recorded as
 * baseline (`first_seen` 0): never new. A feed with fewer than
 * {@link HISTORY_SNAPSHOT.MIN_PRESENT_SHARE} of the recorded trades is not trusted:
 * nothing is written. A rerun in the same hour writes nothing.
 * @param options - Client, trades, snapshot time and keyframe
 * @returns What was written
 */
export async function recordTrades(options: RecordTradesOptions): Promise<RecordTradesResult> {
    const { client, ts } = options;
    const current = inStockKeys(options.trades);
    // An index-only read of the present keys (trade_seen_present)
    const rows = await client.query('SELECT key FROM trade_seen WHERE gone_at IS NULL');
    const present = new Set(rows.map(row => row['key']).filter(key => typeof key === 'string'));
    if (current.size < present.size * HISTORY_SNAPSHOT.MIN_PRESENT_SHARE) {
        return { appeared: 0, gone: 0, baseline: false, skipped: true };
    }
    const appeared = [...current].filter(key => !present.has(key));
    const gone = [...present].filter(key => !current.has(key));
    const baseline = options.keyframe || appeared.length > current.size * HISTORY_SNAPSHOT.MAX_NEW_SHARE;

    // A row that went is present again; its first sighting is reset when it was gone long enough
    // (`WHERE true`: SQLite needs it to tell the upsert from a join in `INSERT … SELECT`)
    await forChunks(client, `INSERT INTO trade_seen(key, first_seen) SELECT value, ?2 FROM json_each(?1) WHERE true
        ON CONFLICT(key) DO UPDATE SET gone_at = NULL,
            first_seen = CASE WHEN gone_at <= ?3 THEN excluded.first_seen ELSE first_seen END`,
    appeared, [baseline ? 0 : ts, ts - HISTORY_SNAPSHOT.TRADE_RETURN_S]);
    await forChunks(client, 'UPDATE trade_seen SET gone_at = ?2 WHERE gone_at IS NULL AND key IN (SELECT value FROM json_each(?1))', gone, [ts]);
    return { baseline, appeared: appeared.length, gone: gone.length, skipped: false };
}
