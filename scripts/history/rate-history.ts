/**
 * Hourly currency-graph exchange rate history (ADR-069): snapshots every
 * connected `(from, to)` currency pair from the unified `CurrencyGraph`
 * (direct or multi-hop composed) into `rate_point` (migration 0021), writing
 * only pairs whose buy or sell rate moved more than 0.5 % (or appeared /
 * vanished).
 *
 * @module scripts/history/rate-history
 */

import { HISTORY_SNAPSHOT } from '../../src/constants/history-snapshot.js';
import type { CurrencyGraph } from '../../src/valuation/currency-graph.js';
import { type D1Client, type D1Statement, runStatements } from './d1-client.js';

/** Table holding the hourly currency-graph rate step series */
export const RATE_POINT_TABLE = 'rate_point';

/** Significant digits kept in persisted currency rates */
const STORED_PRECISION = 6;

/** One currency pair's buy and sell rates in base units */
export interface CurrencyRateRow {
    readonly from: string;
    readonly to: string;
    readonly buy: number | undefined;
    readonly sell: number | undefined;
}

const pairKey = (from: string, to: string): string => `${from}|${to}`;

function roundRate(value: number | undefined): number | undefined {
    return value !== undefined && Number.isFinite(value) && value > 0
        ? Number(value.toPrecision(STORED_PRECISION))
        : undefined;
}

function moved(before: number | undefined, after: number | undefined, epsilon: number): boolean {
    if (before === undefined || after === undefined) { return before !== after; }
    return Math.abs(after - before) > epsilon * Math.abs(before);
}

/**
 * Snapshot every connected ordered `(from, to)` pair of a currency graph
 * @param graph - Currency graph built from the unified valuation model
 * @returns Rows sorted by `(from, to)`
 */
export function collectCurrencyRates(graph: CurrencyGraph): readonly CurrencyRateRow[] {
    const rows: CurrencyRateRow[] = [];
    for (const from of graph.currencies) {
        for (const to of graph.currencies) {
            const quote = from === to ? undefined : graph.quote(from, to);
            const buy = roundRate(quote?.buy);
            const sell = roundRate(quote?.sell);
            if (buy !== undefined || sell !== undefined) {
                rows.push({ from: from.toLowerCase(), to: to.toLowerCase(), buy, sell });
            }
        }
    }
    return rows.toSorted((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/**
 * Diff the current currency rates against the latest recorded rows, returning
 * only new, moved (> epsilon), or vanished pairs.
 * @param previous - Latest recorded row per `from|to`
 * @param next - Current currency rates
 * @param epsilon - Relative change threshold (default 0.5 %)
 * @returns Rows to insert into `rate_point`
 */
export function diffCurrencyRates(
    previous: ReadonlyMap<string, CurrencyRateRow>,
    next: readonly CurrencyRateRow[],
    epsilon: number = HISTORY_SNAPSHOT.MEDIAN_EPSILON
): readonly CurrencyRateRow[] {
    const changed: CurrencyRateRow[] = [];
    const seen = new Set<string>();
    for (const row of next) {
        const key = pairKey(row.from, row.to);
        seen.add(key);
        const prior = previous.get(key);
        if (!prior || moved(prior.buy, row.buy, epsilon) || moved(prior.sell, row.sell, epsilon)) {
            changed.push(row);
        }
    }
    for (const [key, prior] of previous) {
        if (seen.has(key) || (prior.buy === undefined && prior.sell === undefined)) { continue; }
        changed.push({ from: prior.from, to: prior.to, buy: undefined, sell: undefined });
    }
    return changed;
}

async function readLatestRates(client: D1Client): Promise<ReadonlyMap<string, CurrencyRateRow>> {
    const rows = await client.query(`SELECT r.from_currency AS from_currency, r.to_currency AS to_currency, r.buy AS buy, r.sell AS sell
        FROM ${RATE_POINT_TABLE} r
        INNER JOIN (
            SELECT from_currency, to_currency, max(ts) AS max_ts
            FROM ${RATE_POINT_TABLE}
            GROUP BY from_currency, to_currency
        ) latest
          ON latest.from_currency = r.from_currency AND latest.to_currency = r.to_currency AND latest.max_ts = r.ts`);
    const map = new Map<string, CurrencyRateRow>();
    for (const row of rows) {
        const from = row['from_currency'];
        const to = row['to_currency'];
        if (typeof from !== 'string' || typeof to !== 'string') { continue; }
        map.set(pairKey(from, to), {
            from,
            to,
            buy: typeof row['buy'] === 'number' ? row['buy'] : undefined,
            sell: typeof row['sell'] === 'number' ? row['sell'] : undefined,
        });
    }
    return map;
}

/**
 * Record changed currency-graph rates for one hourly snapshot. Idempotent via
 * `INSERT OR IGNORE`.
 * @param client - D1 client
 * @param graph - Unified currency graph
 * @param ts - Snapshot unix timestamp (seconds)
 * @returns Number of rows written
 */
export async function recordCurrencyRates(client: D1Client, graph: CurrencyGraph, ts: number): Promise<number> {
    const previous = await readLatestRates(client);
    const changed = diffCurrencyRates(previous, collectCurrencyRates(graph));
    if (changed.length === 0) { return 0; }
    const statements: D1Statement[] = [];
    for (let start = 0; start < changed.length; start += HISTORY_SNAPSHOT.ROWS_PER_STATEMENT) {
        const json = JSON.stringify(changed.slice(start, start + HISTORY_SNAPSHOT.ROWS_PER_STATEMENT)
            .map(row => [row.from, row.to, row.buy ?? null, row.sell ?? null]));
        statements.push({
            sql: `INSERT OR IGNORE INTO ${RATE_POINT_TABLE}(from_currency, to_currency, ts, buy, sell)
                SELECT value->>0, value->>1, ?2, value->>2, value->>3 FROM json_each(?1)`,
            parameters: [json, ts],
        });
    }
    await runStatements(client, statements);
    return changed.length;
}
