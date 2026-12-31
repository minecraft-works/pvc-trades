/**
 * One price history snapshot (ADR-029): summarise the market, compare it with
 * the latest recorded rows and write only what changed to D1; record the
 * trades that appeared or went (ADR-034, trade-seen.ts).
 * @module scripts/history/snapshot-job
 */

import { HISTORY_SNAPSHOT } from '../../src/constants/history-snapshot.js';
import type { DeviationResult } from '../../src/search/deviation.js';
import type { Trade } from '../../src/types.js';
import type { CurrencyGraph } from '../../src/valuation/currency-graph.js';
import { diffSnapshot, indexRows } from '../../src/valuation/history-diff.js';
import type { SmoothedPriceState } from '../../src/valuation/market-price.js';
import { type MarketRow, summarizeMarket } from '../../src/valuation/market-summary.js';
import type { ValuationSettings } from '../../src/valuation/valuation-settings.js';
import { type D1Client, type D1Statement, runStatements } from './d1-client.js';
import { MARKET_PRICES_TABLE, recordMarketPrices } from './market-prices.js';
import { RATE_POINT_TABLE, recordCurrencyRates } from './rate-history.js';
import { buildShopDeals, recordShopDeals, SHOP_DEALS_TABLE, type ShopPlace } from './shop-deals.js';
import { recordTrades, type RecordTradesResult, TRADE_SEEN_TABLE } from './trade-seen.js';

const SECONDS_PER_HOUR = 3600;

/** Tables the job reads and writes, created by workers/history/migrations */
const TABLES = ['pair', 'price_point', 'snapshot', TRADE_SEEN_TABLE, SHOP_DEALS_TABLE, MARKET_PRICES_TABLE, RATE_POINT_TABLE] as const;

/**
 * The job's tables that the database doesn't have yet: the migrations are
 * applied by the "Deploy Workers" workflow, which may not have run yet
 * @param client - D1 client
 * @returns Missing table names, sorted; empty when the schema is there
 */
export async function missingTables(client: D1Client): Promise<string[]> {
    const names = TABLES.map(name => `'${name}'`).join(', ');
    const rows = await client.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${names})`);
    const present = new Set(rows.map(row => row['name']));
    return TABLES.filter(name => !present.has(name));
}

/** Options for {@link runSnapshot} */
export interface SnapshotOptions {
    readonly client: D1Client;
    /** All processed trades */
    readonly trades: readonly Trade[];
    /** Current time in milliseconds */
    readonly now: number;
    /** Valuation model version (`HISTORY_MODEL_VERSION`) */
    readonly model: number;
    /** Independent shops a pair needs to be recorded */
    readonly minShops: number;
    /** The valuation settings the trades are summarised with (scripts/pipeline/pipeline-settings.ts) */
    readonly settings: ValuationSettings;
    /** More changed rows than this fails the run; defaults to {@link HISTORY_SNAPSHOT.MAX_ROWS_PER_RUN} */
    readonly maxRows?: number;
    /** Record the new trades too (ADR-034); false while the database lacks their table. Default true */
    readonly trackTrades?: boolean;
    /**
     * Each trade's deviation, in the order of the trades: given, the shop deals for the game mod are
     * recorded too (ADR-046, shop-deals.ts). Left out while the database lacks their table
     */
    readonly deviations?: readonly (DeviationResult | undefined)[] | undefined;
    /** Every shop's place, for the shop deals' closed shops (readShopPlaces in shop-deals.ts) */
    readonly shopPlaces?: readonly ShopPlace[];
    /** Record smoothed market prices too; false while the database lacks the table. Default false */
    readonly recordMarketPrices?: boolean;
    /** Previously read EMA state to avoid a duplicate D1 read */
    readonly previousMarketPrices?: SmoothedPriceState | undefined;
    /** Unified currency graph to record into `rate_point` when the table exists */
    readonly currencyGraph?: CurrencyGraph | undefined;
}

/** What a snapshot wrote */
export interface SnapshotResult {
    /** Hour-aligned unix seconds */
    readonly ts: number;
    /** Pairs in the market now */
    readonly pairs: number;
    /** Rows written */
    readonly changed: number;
    /** True when every pair was written because the model changed (or nothing was recorded yet) */
    readonly keyframe: boolean;
    /** True when an earlier run already recorded this hour; nothing was written */
    readonly skipped: boolean;
    /** What the new trades tracking wrote, undefined when it did not run */
    readonly trades: RecordTradesResult | undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
    return typeof value === 'number' ? value : undefined;
}

function toMarketRow(row: Readonly<Record<string, unknown>>): MarketRow | undefined {
    const { item, currency, offers, shops } = row;
    if (typeof item !== 'string' || typeof currency !== 'string' || typeof offers !== 'number' || typeof shops !== 'number') {
        return undefined;
    }
    return { item, currency, offers, shops, median: numberOrUndefined(row['median']), min: numberOrUndefined(row['min']) };
}

/**
 * The latest recorded row of every pair, or nothing when the latest snapshot
 * was made under another model (the next write is then a keyframe)
 * @param client - D1 client
 * @param model - Current model version
 * @returns Rows by pair key, and whether this is a keyframe
 */
async function readPrevious(client: D1Client, model: number): Promise<{ previous: ReadonlyMap<string, MarketRow>; keyframe: boolean }> {
    const [latest] = await client.query('SELECT model FROM snapshot ORDER BY ts DESC LIMIT 1');
    if (latest?.['model'] !== model) { return { previous: new Map(), keyframe: true }; }
    // CROSS JOIN fixes the join order (D1 has no ANALYZE statistics): walk the pairs and look up
    // each pair's latest point in the primary key, instead of scanning every price point
    const rows = await client.query(`SELECT p.item AS item, p.currency AS currency, pt.median AS median, pt.min AS min,
        pt.offers AS offers, pt.shops AS shops
        FROM pair p CROSS JOIN price_point pt
          ON pt.pair_id = p.id AND pt.ts = (SELECT max(ts) FROM price_point WHERE pair_id = p.id)`);
    return { previous: indexRows(rows.map(toMarketRow).filter(row => row !== undefined)), keyframe: false };
}

/**
 * Write rows in chunks, each chunk as one JSON parameter (D1 limits bound
 * parameters per statement: 3 here, the limit is 100). A chunk's two
 * statements and several chunks go in one batch request, so a failed request
 * loses at most what the batch held and a retry rewrites it harmlessly.
 * @param client - D1 client
 * @param ts - Snapshot time
 * @param rows - Rows to write
 */
async function writeRows(client: D1Client, ts: number, rows: readonly MarketRow[]): Promise<void> {
    const statements: D1Statement[] = [];
    for (let start = 0; start < rows.length; start += HISTORY_SNAPSHOT.ROWS_PER_STATEMENT) {
        // Undefined (a vanished pair) serialises as null
        const json = JSON.stringify(rows.slice(start, start + HISTORY_SNAPSHOT.ROWS_PER_STATEMENT)
            .map(row => [row.item, row.currency, row.median, row.min, row.offers, row.shops]));
        statements.push(
            { sql: 'INSERT OR IGNORE INTO pair(item, currency) SELECT value->>0, value->>1 FROM json_each(?1)', parameters: [json] },
            // OR IGNORE: a run completing one that failed halfway in the same hour keeps its points
            { sql: `INSERT OR IGNORE INTO price_point(pair_id, ts, median, min, offers, shops)
                SELECT p.id, ?2, j.value->>2, j.value->>3, j.value->>4, j.value->>5
                FROM json_each(?1) j JOIN pair p ON p.item = j.value->>0 AND p.currency = j.value->>1`, parameters: [json, ts] },
        );
    }
    await runStatements(client, statements);
}

/**
 * Record one snapshot. Fails without writing when more rows changed than
 * {@link HISTORY_SNAPSHOT.MAX_ROWS_PER_RUN}, to protect the D1 write quota.
 * The first complete run of an hour wins: a later run in the same hour (the
 * schedule and a dispatch by the history Worker) writes nothing, so a
 * snapshot never changes after it was served. The snapshot row is written
 * last, so a run that failed halfway is completed by the next one.
 * @param options - Client, trades, time, model and evidence threshold
 * @returns What was written
 */
export async function runSnapshot(options: SnapshotOptions): Promise<SnapshotResult> {
    const { client, trades, model, minShops, settings, maxRows = HISTORY_SNAPSHOT.MAX_ROWS_PER_RUN } = options;
    const ts = Math.floor(options.now / 1000 / SECONDS_PER_HOUR) * SECONDS_PER_HOUR;
    const [recorded] = await client.query('SELECT pairs FROM snapshot WHERE ts = ?1', [ts]);
    if (recorded) {
        return { ts, pairs: numberOrUndefined(recorded['pairs']) ?? 0, changed: 0, keyframe: false, skipped: true, trades: undefined };
    }
    const rows = summarizeMarket(trades, settings, { minShops, maxNameLength: HISTORY_SNAPSHOT.MAX_NAME_LENGTH });
    const { previous, keyframe } = await readPrevious(client, model);
    const changed = diffSnapshot(previous, rows);
    if (changed.length > maxRows) {
        throw new Error(`${String(changed.length)} changed rows exceed the limit of ${String(maxRows)}; nothing written`);
    }
    await writeRows(client, ts, changed);
    // Before the snapshot row, which the Worker takes as the latest complete snapshot: a run that fails in
    // here is completed by the next run of the hour, which finds the trades written so far as present
    const tradesResult = options.trackTrades === false ? undefined : await recordTrades({ client, trades, ts, keyframe });
    if (options.recordMarketPrices) { await recordMarketPrices(client, trades, settings, ts, options.previousMarketPrices); }
    if (options.currencyGraph) { await recordCurrencyRates(client, options.currencyGraph, ts); }
    if (options.deviations) { await recordShopDeals(client, buildShopDeals(trades, options.deviations, ts, options.shopPlaces)); }
    const inStock = trades.filter(trade => trade.stock > 0).length;
    await client.query('INSERT OR IGNORE INTO snapshot(ts, model, trades, pairs, changed) VALUES (?1, ?2, ?3, ?4, ?5)',
        [ts, model, inStock, rows.length, changed.length]);
    return { ts, keyframe, pairs: rows.length, changed: changed.length, skipped: false, trades: tradesResult };
}
