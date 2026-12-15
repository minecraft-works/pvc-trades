/**
 * `GET /trends` of the history Worker (ADR-029): the change of every
 * (item, currency) pair over the last hour, for the trend arrows in the
 * trade rows, and over the last 24 hours and 7 days, for the price change
 * filter (ADR-023). Only real moves are sent: pairs whose cheapest price
 * (the minimum, since shape 4; before it the median) moved at least
 * {@link TREND_FLAT_PCT} %, either way. The cheapest price is what a buyer
 * pays: a dear shop closing moves the median but not the cheapest offer.
 *
 * **The last hour** (`trends`): from the cheapest price that held at the snapshot
 * before the latest one to the cheapest price at the latest snapshot. Snapshots are
 * hourly, but a run can be late or skipped, so the window ends at the
 * previous snapshot's time (from the `snapshot` table) rather than at `to` −
 * 1 hour; points are only written at snapshot times, so the step that holds at
 * `to` − 1 hour is the same. When that snapshot is more than
 * {@link MAX_GAP_SECONDS} older than the latest (the job did not run for a
 * while), or there is none in the current model, the hour has no trends: a
 * change over a longer gap would read as an hourly one.
 *
 * **24 hours and 7 days** (`windows`, since shape 2): `trendOf()` of the
 * trade details over the same points (its `min` metric): from the cheapest
 * price that held at `to` − the window to the one at `to`. A pair needs a
 * point at or before the window's start in the current model, so until the
 * history is that old the window is empty.
 *
 * Every window needs prices at both ends and at least {@link TREND_MIN_SHOPS}
 * independent shops at the latest. With the step model (only changed rows
 * are written), only pairs with a point after the window's start can have moved.
 *
 * → `{ from, to, since, trends: { "<item>|<currency>": <change in percent> }, windows: { "24h": {…}, "7d": {…} } }`:
 * `from` is the previous snapshot (0 without one), `to` the latest, `since`
 * (shape 3) the first snapshot of the current model (0 without one), which
 * tells the client from when a window has data (`since` ≤ `to` − the window);
 * names as in `/history` (lowercase valuation names, the client's
 * `getPairKey()`). `trends` keeps the shape clients before `windows` read.
 */

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface TrendsDatabase {
    prepare: (query: string) => {
        bind: (...values: readonly number[]) => { all: () => Promise<{ results: readonly Record<string, unknown>[] }> };
    };
}

/**
 * Smallest change sent (percent, either way); smaller ones read as steady.
 * Must match PRICE_TRENDS.FLAT_PCT in src/constants/thresholds.ts.
 */
const TREND_FLAT_PCT = 3;

/**
 * Independent shops the latest point needs: the default of
 * `analysis.minIndependentShopsPerItem` (public/config.json), which the
 * trade details pass to `trendOf()`. The snapshot job records no pair with
 * fewer, so this only matters if that setting is raised.
 */
const TREND_MIN_SHOPS = 2;

/** Longest time between the two snapshots compared: one skipped hourly run */
const MAX_GAP_SECONDS = 7200;

/** The longer windows, in seconds */
const DAY_SECONDS = 86_400;
const WEEK_SECONDS = 7 * DAY_SECONDS;

/** Version of the answer's shape (in its ETag): 2 added `windows`, 3 added `since`, 4 moved from the median to the cheapest price */
export const TRENDS_SHAPE = 4;

/**
 * Cache lifetime of `/trends`: shorter than the other answers, so a new
 * snapshot reaches the rows within minutes (the client fetches again soon after
 * each snapshot, see src/history/trends-schedule.ts)
 */
export const TRENDS_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';

/** Snapshots of the current model */
export interface TrendWindow {
    /** Latest snapshot of the current model (unix seconds), 0 without one */
    readonly to: number;
    /** First snapshot of the current model: older points belong to another model */
    readonly start: number;
}

/** Change in percent per pair key */
type Moves = Readonly<Record<string, number>>;

/** Body of a `/trends` answer */
export interface TrendsBody {
    /** The previous snapshot, unix seconds; 0 without one */
    readonly from: number;
    /** The latest snapshot, unix seconds */
    readonly to: number;
    /** The first snapshot of the current model, unix seconds; 0 without one */
    readonly since: number;
    /** The last hour */
    readonly trends: Moves;
    /** The longer windows */
    readonly windows: { readonly '24h': Moves; readonly '7d': Moves };
}

/** The snapshot before the latest one: a seek in the primary key (one bound, so no range walk) */
const PREVIOUS_SNAPSHOT_QUERY = 'SELECT max(ts) AS previous FROM snapshot WHERE ts < ?1';

/**
 * Per pair (walking `pair`; CROSS JOIN keeps SQLite from scanning
 * `price_point` instead, see ADR-029 §3), with primary-key lookups only:
 * the latest point (`cur`), only when it is newer than the window's start,
 * and the cheapest price that held at the start (`past`). Every `ts`
 * range has a single lower bound: given two, SQLite seeks to only one and
 * filters on the other, which walked every point since the model start.
 * ?1 model start, ?2 window start, ?3 latest snapshot, ?4 shops.
 */
const TRENDS_QUERY = `SELECT p.item AS item, p.currency AS currency, cur.min AS latest,
    (SELECT min FROM price_point WHERE pair_id = p.id AND ts >= ?1 AND ts <= ?2 ORDER BY ts DESC LIMIT 1) AS past
    FROM pair p CROSS JOIN price_point cur ON cur.pair_id = p.id
        AND cur.ts = (SELECT max(ts) FROM price_point WHERE pair_id = p.id AND ts <= ?3)
    WHERE cur.ts > ?2 AND cur.min IS NOT NULL AND cur.shops >= ?4`;

/** The latest answer: an isolate answers repeats for the same snapshot without reading D1 again */
let cachedTrends: { readonly key: string; readonly body: TrendsBody } | undefined;

/**
 * A change in percent as sent: truncated toward zero to one decimal. Unlike
 * rounding, this keeps the client's decisions on the exact value: `|x| < 3`
 * (steady) and `Math.round(|x|)` (the label) come out the same.
 * @param past - Cheapest price at the window's start, positive
 * @param latest - Cheapest price now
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
 * @returns `[pair key, change]`, or nothing without a positive past price or a real move
 */
function toEntry(row: Readonly<Record<string, unknown>>): [string, number][] {
    const past = finiteNumber(row['past']);
    const latest = finiteNumber(row['latest']);
    const { item, currency } = row;
    if (past === undefined || past <= 0 || latest === undefined || typeof item !== 'string' || typeof currency !== 'string') { return []; }
    const change = trendPercent(past, latest);
    return Math.abs(change) < TREND_FLAT_PCT ? [] : [[`${item}|${currency}`, change]];
}

/**
 * The pairs that moved since a time
 * @param database - Database
 * @param window - Latest snapshot and model start
 * @param from - Start of the window: the cheapest price that held then is compared
 * @returns Change in percent per pair key
 */
async function loadMoves(database: TrendsDatabase, window: TrendWindow, from: number): Promise<Moves> {
    const { results } = await database.prepare(TRENDS_QUERY).bind(window.start, from, window.to, TREND_MIN_SHOPS).all();
    return Object.fromEntries(results.flatMap(row => toEntry(row)));
}

/**
 * The 24-hour and 7-day changes; empty for a window that starts before the
 * model's first snapshot (no point that old)
 * @param database - Database
 * @param window - Latest snapshot and model start
 * @returns Changes per window
 */
async function loadLongWindows(database: TrendsDatabase, window: TrendWindow): Promise<TrendsBody['windows']> {
    const moves = async (seconds: number): Promise<Moves> => {
        const from = window.to - seconds;
        return from >= window.start ? loadMoves(database, window, from) : {};
    };
    const [day, week] = await Promise.all([moves(DAY_SECONDS), moves(WEEK_SECONDS)]);
    return { '24h': day, '7d': week };
}

/**
 * The change of every pair that moved over the last hour, 24 hours and 7
 * days, read with one query per window
 * @param database - Database
 * @param window - Latest snapshot and model start
 * @returns The answer's body
 */
export async function loadTrends(database: TrendsDatabase, window: TrendWindow): Promise<TrendsBody> {
    if (window.to === 0) { return { from: 0, to: 0, since: 0, trends: {}, windows: { '24h': {}, '7d': {} } }; }
    const key = `${String(window.to)}-${String(window.start)}`;
    if (cachedTrends?.key === key) { return cachedTrends.body; }

    const snapshots = await database.prepare(PREVIOUS_SNAPSHOT_QUERY).bind(window.to).all();
    const previous = finiteNumber(snapshots.results[0]?.['previous']) ?? 0;
    // Older snapshots belong to another model
    const from = previous >= window.start ? previous : 0;
    const comparable = from > 0 && window.to - from <= MAX_GAP_SECONDS;
    const trends = comparable ? await loadMoves(database, window, from) : {};
    const body = { from, trends, to: window.to, since: window.start, windows: await loadLongWindows(database, window) };
    cachedTrends = { key, body };
    return body;
}