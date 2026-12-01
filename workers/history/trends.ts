/**
 * `GET /trends` of the history Worker (ADR-029): the 7-day trend of every
 * (item, currency) pair in one answer, for the trend arrows in the trade rows.
 *
 * Same definition as `trendOf()` in src/history/price-trend.ts, applied to
 * what `/history?days=30` returns (the chart in the trade details), so the
 * arrow and the chart agree: the change from the median that held 7 days
 * before the latest snapshot to the median that holds at it; none when either
 * is missing, the latest point has fewer than {@link TREND_MIN_SHOPS}
 * independent shops, or the 30-day window has fewer than two medians.
 *
 * → `{ to, trends: { "<item>|<currency>": <change in percent> } }`, names as in
 * `/history` (lowercase valuation names, the client's `getPairKey()`).
 */

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface TrendsDatabase {
    prepare: (query: string) => {
        bind: (...values: readonly number[]) => { all: () => Promise<{ results: readonly Record<string, unknown>[] }> };
    };
}

/** Days the trend looks back; must match PRICE_TRENDS.DAYS in src/constants.ts */
const TREND_DAYS = 7;

/**
 * Days of the chart the trade details show (HISTORY.DEFAULT_DAYS): `trendOf()`
 * needs two medians among the points `/history` returns for that window
 */
export const TREND_CHART_DAYS = 30;

/**
 * Independent shops the latest point needs: the default of
 * `analysis.minIndependentShopsPerItem` (public/config.json), which the
 * trade details pass to `trendOf()`. The snapshot job records no pair with
 * fewer, so this only matters if that setting is raised.
 */
const TREND_MIN_SHOPS = 2;

const SECONDS_PER_DAY = 86_400;

/** Window of the latest snapshot */
export interface TrendWindow {
    /** Latest snapshot of the current model (unix seconds), 0 without one */
    readonly to: number;
    /** Start of the chart window (`to` − {@link TREND_CHART_DAYS} days) */
    readonly from: number;
    /** First snapshot of the current model: older points belong to another model */
    readonly start: number;
}

/** Body of a `/trends` answer */
export interface TrendsBody {
    readonly to: number;
    readonly trends: Readonly<Record<string, number>>;
}

/**
 * Per pair (walking `pair`; CROSS JOIN keeps SQLite from scanning
 * `price_point` instead, see ADR-029 §3), with primary-key lookups only:
 * the latest point (`cur`), the median that held at the trend's start
 * (`past`), and whether another median lies in the chart window before `cur`.
 * Each `ts` range has one lower bound (`max()` of the model start and the
 * window's step): SQLite seeks to only one of two separate bounds and filters
 * on the other, which walked every point since the model start.
 * ?1 model start, ?2 chart window start, ?3 trend start, ?4 latest snapshot, ?5 shops.
 */
const TRENDS_QUERY = `SELECT p.item AS item, p.currency AS currency, cur.median AS latest,
    (SELECT median FROM price_point WHERE pair_id = p.id AND ts >= ?1 AND ts <= ?3 ORDER BY ts DESC LIMIT 1) AS past
    FROM pair p CROSS JOIN price_point cur ON cur.pair_id = p.id
        AND cur.ts = (SELECT max(ts) FROM price_point WHERE pair_id = p.id AND ts <= ?4)
    WHERE cur.ts >= ?1 AND cur.median IS NOT NULL AND cur.shops >= ?5
      AND EXISTS (SELECT 1 FROM price_point WHERE pair_id = p.id AND ts < cur.ts AND median IS NOT NULL
          AND ts >= max(?1, coalesce((SELECT max(ts) FROM price_point WHERE pair_id = p.id AND ts <= ?2), ?2)))`;

/** The latest answer: an isolate answers repeats for the same snapshot without reading D1 again */
let cachedTrends: { readonly key: string; readonly body: TrendsBody } | undefined;

/**
 * A change in percent as sent: truncated toward zero to one decimal. Unlike
 * rounding, this keeps the client's decisions on the exact value: `|x| < 3`
 * (flat) and `Math.round(|x|)` (the label) come out the same.
 * @param past - Median at the trend's start, positive
 * @param latest - Median now
 * @returns Change in percent, e.g. -12.3
 */
export function trendPercent(past: number, latest: number): number {
    const change = (latest - past) / past * 100;
    // `+ 0` turns -0 into 0
    return Math.trunc(change * 10) / 10 + 0;
}

function finiteNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * A row of {@link TRENDS_QUERY} as an entry of the answer
 * @param row - Row
 * @returns `[pair key, change]`, or nothing without a positive past median
 */
function toEntry(row: Readonly<Record<string, unknown>>): [string, number][] {
    const past = finiteNumber(row['past']);
    const latest = finiteNumber(row['latest']);
    const { item, currency } = row;
    if (past === undefined || past <= 0 || latest === undefined || typeof item !== 'string' || typeof currency !== 'string') { return []; }
    return [[`${item}|${currency}`, trendPercent(past, latest)]];
}

/**
 * The trend of every pair with one, read with a single query
 * @param database - Database
 * @param window - Latest snapshot, chart window and model start
 * @returns The answer's body
 */
export async function loadTrends(database: TrendsDatabase, window: TrendWindow): Promise<TrendsBody> {
    if (window.to === 0) { return { to: 0, trends: {} }; }
    const key = `${String(window.to)}-${String(window.start)}`;
    if (cachedTrends?.key === key) { return cachedTrends.body; }

    const trendStart = window.to - TREND_DAYS * SECONDS_PER_DAY;
    const { results } = await database.prepare(TRENDS_QUERY)
        .bind(window.start, window.from, trendStart, window.to, TREND_MIN_SHOPS).all();
    const body = { to: window.to, trends: Object.fromEntries(results.flatMap(row => toEntry(row))) };
    cachedTrends = { key, body };
    return body;
}
