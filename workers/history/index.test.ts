import { afterEach, describe, expect, test, vi } from 'vitest';

import { trendOf } from '../../src/history/price-trend.js';
import type { D1Stub } from '../../tests/helpers/d1-stub.js';
import {
    compareModelStarts, DAY, type HistoryBindings,
historyRequest as request, hourlyHistory, NOW, pair, REPOSITORY, RETENTION_RUN, setup, SITE, snapshots, } from '../../tests/helpers/history-fixtures.js';
import worker from './index.js';
import { trendPercent } from './trends.js';

const WORKFLOW_URL = `https://api.github.com/repos/${REPOSITORY}/actions/workflows/history-snapshot.yml`;

async function fetchJson(query: string, env: HistoryBindings): Promise<unknown> {
    const response = await worker.fetch(request(query), env);
    return response.json();
}

/**
 * A response's headers
 * @param response - Response
 * @returns Its headers by lowercase name
 */
function headersOf(response: Response): Record<string, string> {
    return Object.fromEntries(response.headers);
}

describe('history worker', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test('answers 404 for other paths and 405 for other methods', async () => {
        const { env } = setup();

        const root = await worker.fetch(new Request('https://pvc-history.test/'), env);
        expect(root.status).toBe(404);
        const post = await worker.fetch(request('item=elytra', { method: 'POST' }), env);
        expect(post.status).toBe(405);
        expect(post.headers.get('Allow')).toBe('GET, OPTIONS');
    });

    test('echoes allowed origins only, and always varies on Origin', async () => {
        const { env } = setup();

        const allowed = await worker.fetch(request('item=elytra'), env);
        const denied = await worker.fetch(request('item=elytra', { headers: { Origin: 'https://evil.example' } }), env);
        const preflight = await worker.fetch(request('item=elytra', { method: 'OPTIONS' }), env);

        expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
        expect(allowed.headers.get('Access-Control-Expose-Headers')).toBe('Date');
        expect(denied.headers.get('Access-Control-Allow-Origin')).toBeNull();
        expect(denied.headers.get('Vary')).toBe('Origin');
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS');
    });

    test('marks answers cacheable per origin for the browser and Workers Caching, errors not', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW);

        const answer = await worker.fetch(request('item=elytra&currency=diamond'), env);
        const error = await worker.fetch(request('item='), env);

        expect(answer.headers.get('Cache-Control')).toBe('public, max-age=900, stale-while-revalidate=3600');
        expect(answer.headers.get('Vary')).toBe('Origin');
        expect(error.headers.get('Cache-Control')).toBe('no-store');
    });

    test('pins every header of each kind of answer', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW);
        const cors = { 'vary': 'Origin', 'access-control-allow-origin': SITE, 'access-control-expose-headers': 'Date' };
        const fetchFrom = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://pvc-history.test${path}`, { headers: { Origin: SITE }, ...init }), env);
        const jsonError = { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' };

        const answer = await fetchFrom('/history?item=elytra&currency=diamond');
        const etag = `"${String(NOW)}-1"`;
        const current = await fetchFrom('/history?item=elytra&currency=diamond', { headers: { Origin: SITE, 'If-None-Match': etag } });
        const index = await fetchFrom('/map-art');
        const indexEtag = index.headers.get('ETag') ?? '';

        expect(headersOf(answer)).toEqual({ ...cors, 'content-type': 'application/json', 'cache-control': 'public, max-age=900, stale-while-revalidate=3600', etag });
        expect(headersOf(current)).toEqual(headersOf(answer));
        expect(current.status).toBe(304);
        expect(headersOf(index)).toEqual({ ...cors, 'content-type': 'application/json', 'cache-control': 'public, max-age=900, stale-while-revalidate=3600', etag: indexEtag });
        expect(headersOf(await fetchFrom('/map-art', { headers: { Origin: SITE, 'If-None-Match': indexEtag } }))).toEqual(headersOf(index));
        expect(headersOf(await fetchFrom('/history?item='))).toEqual(jsonError);
        const notFound = await fetchFrom('/nothing');
        expect(headersOf(notFound)).toEqual(jsonError);
        expect(await notFound.json()).toEqual({ error: 'Not found' });
        expect(headersOf(await fetchFrom(`/map-art/${'a'.repeat(64)}`))).toEqual(jsonError);
        expect(headersOf(await fetchFrom('/history', { method: 'OPTIONS' })))
            .toEqual({ ...cors, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' });
        expect(headersOf(await fetchFrom('/nothing', { method: 'POST' }))).toEqual({ ...cors, allow: 'GET, OPTIONS' });
        expect(headersOf(await fetchFrom('/history?item=elytra&at=1'))).toEqual({
            ...cors, 'cache-control': 'no-store', 'location': `https://pvc-history.test/history?item=elytra&at=${String(NOW)}`,
        });
        expect(headersOf(await worker.fetch(new Request('https://pvc-history.test/history?item=elytra'), env))).toEqual({
            'vary': 'Origin', 'content-type': 'application/json', 'cache-control': 'public, max-age=900, stale-while-revalidate=3600', etag,
        });
    });

    test('answers 503 without caching when the database fails', async () => {
        const { env } = setup();
        const error = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
        const failing = { ...env, DB: { ...env.DB, prepare: () => { throw new Error('D1 down'); } } };

        const response = await worker.fetch(request('item=elytra'), failing);

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: 'History unavailable' });
        expect(Object.fromEntries(response.headers)).toEqual({
            'vary': 'Origin', 'access-control-allow-origin': SITE, 'access-control-expose-headers': 'Date',
            'content-type': 'application/json', 'cache-control': 'no-store',
        });
        expect(error).toHaveBeenCalled();
        error.mockRestore();
    });
    test('hourly runs outside the retention hour delete nothing', async () => {
        const { database, env } = setup();
        const old = NOW - 800 * DAY;
        snapshots(database, 1, old - DAY, NOW);
        pair(database, 1, 'sand', 'emerald', [[old - DAY, 1, 1], [old, 2, 1]]);

        for (let hour = 4; hour < 27; hour++) {
            await worker.scheduled({ scheduledTime: (RETENTION_RUN + (hour - 3) * 3600) * 1000 }, env);
        }

        expect(database.rows('SELECT count(*) AS n FROM price_point')).toEqual([{ n: 2 }]);
        expect(database.executed.filter(sql => sql.startsWith('DELETE'))).toEqual([]);
    });
});

function trendsRequest(init: RequestInit = {}, path = '/trends'): Request {
    return new Request(`https://pvc-history.test${path}`, { headers: { Origin: SITE }, ...init });
}

// A pair in diamond with points `[ts, median, shops]`
function pairWithShops(database: D1Stub, id: number, item: string, points: readonly (readonly [number, number | null, number])[]): void {
    database.exec(`INSERT INTO pair(id, item, currency) VALUES (${String(id)}, '${item}', 'diamond')`);
    for (const [ts, median, shops] of points) {
        const value = median === null ? 'NULL' : String(median);
        database.exec(`INSERT INTO price_point VALUES (${String(id)}, ${String(ts)}, ${value}, ${value}, 3, ${String(shops)})`);
    }
}

interface TrendsAnswer { from: number; to: number; since: number; trends: Record<string, number>; windows: Record<'24h' | '7d', Record<string, number>> }

/**
 * The last hour of an answer of `/trends`
 * @param body - Answer
 * @returns Its `from`, `to` and `trends`
 */
function lastHour(body: unknown): unknown {
    const { from, to, trends } = body as TrendsAnswer;
    return { from, to, trends };
}

async function trendsOf(env: HistoryBindings): Promise<unknown> {
    const response = await worker.fetch(trendsRequest(), env);
    return lastHour(await response.json());
}

describe('trends', () => {
    const HOUR = 3600;
    /** The Worker keeps the latest trends per snapshot in memory: each test gets its own snapshot time */
    let snapshotHour = 0;
    function nextSnapshot(): number {
        snapshotHour += 1;
        return NOW + snapshotHour * HOUR;
    }

    test('sends the real moves over the last hour, 24 hours and 7 days: trendOf over the chart', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 0, now - 60 * DAY);
        snapshots(database, 1, now - 50 * DAY, now - 2 * HOUR, now - HOUR, now);
        const cases: readonly (readonly [string, readonly (readonly [number, number | null, number])[]])[] = [
            ['falling', [[now - 40 * DAY, 15, 3], [now - 3 * DAY, 14, 3], [now, 13.2, 3]]],
            ['rising', [[now - 10 * DAY, 10, 2], [now, 10.4, 2]]],
            ['below the threshold', [[now - 10 * DAY, 10, 2], [now, 10.29, 2]]],
            ['moved the hour before', [[now - 10 * DAY, 10, 2], [now - HOUR, 12, 2]]],
            ['unchanged for long', [[now - 40 * DAY, 15, 3]]],
            ['new', [[now, 15, 3]]],
            ['back after vanishing', [[now - 10 * DAY, 10, 3], [now - HOUR, null, 0], [now, 12, 3]]],
            ['vanished', [[now - 10 * DAY, 10, 3], [now, null, 0]]],
            ['too few shops', [[now - 10 * DAY, 10, 3], [now, 12, 1]]],
            ['older model', [[now - 55 * DAY, 10, 3], [now, 12, 3]]],
            ['after the snapshot', [[now - 10 * DAY, 10, 3], [now + HOUR, 12, 3]]],
        ];
        for (const [index, [item, points]] of cases.entries()) { pairWithShops(database, index + 1, item, points); }

        const response = await worker.fetch(trendsRequest(), env);
        const body = await response.json() as TrendsAnswer;

        expect(response.status).toBe(200);
        expect(body.since).toBe(now - 50 * DAY);
        expect(lastHour(body)).toEqual({ from: now - HOUR, to: now, trends: { 'falling|diamond': -5.7, 'rising|diamond': 4 } });
        expect(body.windows).toEqual({
            '24h': { 'falling|diamond': -5.7, 'rising|diamond': 4, 'moved the hour before|diamond': 20, 'back after vanishing|diamond': 20 },
            '7d': { 'falling|diamond': -12, 'rising|diamond': 4, 'moved the hour before|diamond': 20, 'back after vanishing|diamond': 20 },
        });
        // The trade details read the same changes from the chart's points (price-history-view.ts)
        const windows = [[body.trends, 1 / 24], [body.windows['24h'], 1], [body.windows['7d'], 7]] as const;
        for (const [item] of cases) {
            const history = await fetchJson(`item=${encodeURIComponent(item)}&currency=diamond&days=30`, env) as { to: number; points: [number, number | null, number | null, number, number][] };
            const points = history.points.map(([ts, median, min, offers, shops]) => ({ ts, offers, shops, median: median ?? undefined, min: min ?? undefined }));
            for (const [moves, windowDays] of windows) {
                const trend = trendOf(points, { metric: 'min', now: history.to, minShops: 2, windowDays });
                const change = trend === undefined ? undefined : Math.trunc(trend.changePct * 10) / 10 + 0;
                expect(moves[`${item}|diamond`], `${item} over ${String(windowDays)} days`).toBe(change !== undefined && Math.abs(change) >= 3 ? change : undefined);
            }
        }
    });

    test('follows the cheapest price, not the median: a dear shop closing is no drop', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - 2 * HOUR, now - HOUR, now);
        const cases: readonly (readonly [string, number, number, number, number])[] = [
            // item, median before, median now, cheapest before, cheapest now
            ['dear shop closed', 10, 8, 5, 5],
            ['cheapest fell', 10, 10, 6, 4],
            ['cheapest shop closed', 10, 10, 5, 8],
        ];
        for (const [index, [item, medianBefore, medianNow, minBefore, minNow]] of cases.entries()) {
            const id = index + 1;
            database.exec(`INSERT INTO pair(id, item, currency) VALUES (${String(id)}, '${item}', 'diamond')`);
            database.exec(`INSERT INTO price_point VALUES (${String(id)}, ${String(now - 2 * HOUR)}, ${String(medianBefore)}, ${String(minBefore)}, 3, 3)`);
            database.exec(`INSERT INTO price_point VALUES (${String(id)}, ${String(now)}, ${String(medianNow)}, ${String(minNow)}, 3, 3)`);
        }

        expect(await trendsOf(env)).toEqual({ from: now - HOUR, to: now, trends: { 'cheapest fell|diamond': -33.3, 'cheapest shop closed|diamond': 60 } });
    });

    test('has no 24-hour or 7-day changes until the history is that old', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 0, now - 9 * DAY);
        snapshots(database, 1, now - 2 * DAY, now);
        pairWithShops(database, 1, 'elytra', [[now - 8 * DAY, 30, 3], [now - 2 * DAY, 10, 3], [now, 12, 3]]);

        const response = await worker.fetch(trendsRequest(), env);
        const body = await response.json() as TrendsAnswer;

        expect(body.windows).toEqual({ '24h': { 'elytra|diamond': 20 }, '7d': {} });
    });

    test('says when the current model\'s history starts, so the client knows from when a window has data', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 0, now - 9 * DAY);
        snapshots(database, 1, now - 5 * HOUR, now - HOUR, now);

        const response = await worker.fetch(trendsRequest(), env);
        const body = await response.json() as TrendsAnswer;

        expect(body.since).toBe(now - 5 * HOUR);
        expect(body.windows).toEqual({ '24h': {}, '7d': {} });
    });

    test('compares with the snapshot before a skipped one', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - 3 * HOUR, now - 2 * HOUR, now);
        pairWithShops(database, 1, 'elytra', [[now - 10 * DAY, 10, 3], [now - 2 * HOUR, 12, 3], [now, 15, 3]]);

        expect(await trendsOf(env)).toEqual({ from: now - 2 * HOUR, to: now, trends: { 'elytra|diamond': 25 } });
    });

    test('has no trends after a longer gap, without reading the points', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - 3 * HOUR, now);
        pairWithShops(database, 1, 'elytra', [[now - 10 * DAY, 10, 3], [now, 15, 3]]);

        expect(await trendsOf(env)).toEqual({ from: now - 3 * HOUR, to: now, trends: {} });
        expect(database.executed.filter(sql => sql.includes('FROM pair p'))).toEqual([]);
    });

    test('has no trends at the first snapshot of a model', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 0, now - HOUR);
        snapshots(database, 1, now);
        pairWithShops(database, 1, 'elytra', [[now - HOUR, 10, 3], [now, 15, 3]]);

        expect(await trendsOf(env)).toEqual({ from: 0, to: now, trends: {} });
    });

    test('truncates the change toward zero to one decimal', () => {
        expect(trendPercent(100, 87.68)).toBe(-12.3);
        expect(trendPercent(100, 102.99)).toBe(2.9);
        expect(trendPercent(3, 3)).toBe(0);
        expect(Object.is(trendPercent(100, 99.99), 0)).toBe(true);
    });

    test('is empty before the first snapshot', async () => {
        const { env } = setup();

        expect(await trendsOf(env)).toEqual({ from: 0, to: 0, trends: {} });
        const response = await worker.fetch(trendsRequest(), env);
        const body = await response.json() as TrendsAnswer;
        expect(body.since).toBe(0);
    });

    test('is cacheable per snapshot for a few minutes and answers 304 to a current validator without reading the points', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now);
        const first = await worker.fetch(trendsRequest(), env);
        const etag = first.headers.get('ETag') ?? '';
        database.executed.length = 0;

        const second = await worker.fetch(trendsRequest({ headers: { Origin: SITE, 'If-None-Match': etag } }), env);

        expect(first.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=60');
        expect(first.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
        expect(first.headers.get('Vary')).toBe('Origin');
        expect(etag).toBe(`"${String(now)}-1-s4"`);
        expect(second.status).toBe(304);
        expect(database.executed).toHaveLength(1);
    });

    test('reads the points once per snapshot', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - 2 * DAY, now - HOUR, now);
        pairWithShops(database, 1, 'elytra', [[now - 2 * DAY, 10, 3], [now, 12, 3]]);

        await worker.fetch(trendsRequest(), env);
        const reads = database.executed.length;
        const again = await worker.fetch(trendsRequest({ headers: { Origin: 'http://localhost:5173' } }), env);

        expect(lastHour(await again.json())).toEqual({ from: now - HOUR, to: now, trends: { 'elytra|diamond': 20 } });
        // The last hour and 24 hours (the history is two days old), then nothing but the snapshot lookups
        expect(database.executed.slice(0, reads).filter(sql => sql.includes('FROM pair p'))).toHaveLength(2);
        expect(database.executed.slice(reads).filter(sql => sql.includes('FROM pair p'))).toEqual([]);
    });

    test('rejects a query string, other paths and methods', async () => {
        const { env } = setup();

        const query = await worker.fetch(trendsRequest({}, '/trends?v=2'), env);
        const path = await worker.fetch(trendsRequest({}, '/trends/x'), env);
        const post = await worker.fetch(trendsRequest({ method: 'POST' }), env);

        expect(query.status).toBe(400);
        expect(path.status).toBe(404);
        expect(post.status).toBe(405);
        expect(post.headers.get('Allow')).toBe('GET, OPTIONS');
    });

    test('walks the pairs with primary-key lookups instead of scanning every price point', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - HOUR, now);

        await worker.fetch(trendsRequest(), env);

        const query = database.executed.find(sql => sql.includes('FROM pair p')) ?? '';
        const plan = database.rows(`EXPLAIN QUERY PLAN ${query}`).map(row => String(row['detail']));
        expect(plan.some(detail => detail.startsWith('SCAN p'))).toBe(true);
        expect(plan.filter(detail => /^SCAN (?:cur|price_point|snapshot)\b/.test(detail))).toEqual([]);
        const previous = database.executed.find(sql => sql.includes('AS previous')) ?? '';
        const previousPlan = database.rows(`EXPLAIN QUERY PLAN ${previous}`).map(row => String(row['detail']));
        expect(previousPlan.filter(detail => detail.startsWith('SCAN'))).toEqual([]);
    });

    test('reads only its windows, however long the history before them', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshots(database, 1, now - 30 * DAY, now - HOUR, now);
        const early = hourlyHistory(database, { pairs: 20, points: 10_000, until: now });

        const times = await compareModelStarts(database, early, () => worker.fetch(trendsRequest(), env));

        // The model start differs between the two bodies, and so does `since`: only the changes must not
        const [long, short] = (times.bodies as TrendsAnswer[]).map(({ since: _since, ...rest }) => rest);
        expect(long).toEqual(short);
        expect(Object.keys((times.bodies[0] as TrendsAnswer).trends)).toHaveLength(20);
        // 24 hours back the median was 10 + 24 % 7; 7 days back it was 10 again (flat)
        expect(Object.keys((times.bodies[0] as TrendsAnswer).windows['24h'])).toHaveLength(20);
        expect(times.long).toBeLessThan(times.short * 3 + 5);
    });
});
/** A run of the snapshot workflow as GitHub lists it (the fields the Worker reads) */
interface StubRun { readonly status: string; readonly created_at: string }

/**
 * Stub GitHub's API: the workflow is in `state` with the latest `runs`, every other call succeeds
 * @param state - Workflow state, or an HTTP status to fail every call with
 * @param runs - Latest runs, newest first
 * @returns The fetch mock
 */
function stubGitHub(state: string | number, runs: readonly StubRun[] = []): ReturnType<typeof vi.fn<typeof fetch>> {
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
        if (typeof state === 'number') { return Promise.resolve(new Response('error', { status: state })); }
        if ((init?.method ?? 'GET') !== 'GET') { return Promise.resolve(new Response(undefined, { status: 204 })); }
        const url = input instanceof Request ? input.url : input.toString();
        return Promise.resolve(url.includes('/runs?') ? Response.json({ total_count: runs.length, workflow_runs: runs }) : Response.json({ state }));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

// Method and URL of each request
function calls(fetchMock: ReturnType<typeof stubGitHub>): string[] {
    return fetchMock.mock.calls.map(([input, init]) => {
        const url = input instanceof Request ? input.url : input.toString();
        return `${init?.method ?? 'GET'} ${url}`;
    });
}

function iso(ts: number): string {
    return new Date(ts * 1000).toISOString();
}

function withToken(env: HistoryBindings): HistoryBindings {
    return { ...env, GITHUB_DISPATCH_TOKEN: 'token' };
}

describe('snapshot workflow trigger', () => {
    const HOUR = 3600;
    /** The Cron's run at :40 in the hour starting at NOW */
    const RUN = NOW + 40 * 60;
    const RUNS_URL = `${WORKFLOW_URL}/runs?per_page=5&exclude_pull_requests=true`;

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    test('an hour without a snapshot starts the workflow on main when no run is on its way', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - HOUR);
        const fetchMock = stubGitHub('active', [{ status: 'completed', created_at: iso(NOW - HOUR + 17 * 60) }]);
        const log = vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await worker.scheduled({ scheduledTime: RUN * 1000 }, withToken(env));

        expect(calls(fetchMock)).toEqual([`GET ${WORKFLOW_URL}`, `GET ${RUNS_URL}`, `POST ${WORKFLOW_URL}/dispatches`]);
        const dispatch = fetchMock.mock.calls[2]?.[1];
        expect(dispatch?.body).toBe(JSON.stringify({ ref: 'main' }));
        const headers = new Headers(dispatch?.headers);
        expect(headers.get('Authorization')).toBe('Bearer token');
        expect(headers.get('User-Agent')).not.toBeNull();
        expect(headers.get('X-GitHub-Api-Version')).toBe('2022-11-28');
        expect(log).toHaveBeenCalledWith(expect.stringContaining('started the snapshot workflow'));
    });

    test('the current hour\'s snapshot, or no token, makes no GitHub request', async () => {
        const { database, env } = setup();
        const fetchMock = stubGitHub('active');

        snapshots(database, 1, NOW);
        await worker.scheduled({ scheduledTime: RUN * 1000 }, withToken(env));
        await worker.scheduled({ scheduledTime: (NOW + 3599) * 1000 }, withToken(env));
        await worker.scheduled({ scheduledTime: (RUN + 5 * HOUR) * 1000 }, env);

        expect(fetchMock).not.toHaveBeenCalled();
    });

    test.each([
        ['queued', NOW - HOUR + 17 * 60],
        ['in_progress', NOW - 5 * 60],
        ['pending', NOW + 17 * 60],
        ['completed', NOW + 17 * 60],
    ])('does not start another run when the latest one is %s (created at %i)', async (status, created) => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - HOUR);
        const fetchMock = stubGitHub('active', [{ status, created_at: iso(created) }, { status: 'completed', created_at: iso(NOW - HOUR) }]);
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await worker.scheduled({ scheduledTime: RUN * 1000 }, withToken(env));

        expect(calls(fetchMock)).toEqual([`GET ${WORKFLOW_URL}`, `GET ${RUNS_URL}`]);
    });

    test('turns a workflow GitHub turned off for inactivity on again, and starts it', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - 70 * DAY);
        const fetchMock = stubGitHub('disabled_inactivity');
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await worker.scheduled({ scheduledTime: RUN * 1000 }, withToken(env));

        expect(calls(fetchMock)).toEqual([`GET ${WORKFLOW_URL}`, `PUT ${WORKFLOW_URL}/enable`, `POST ${WORKFLOW_URL}/dispatches`]);
    });

    test('leaves a workflow that someone turned off alone', async () => {
        const { env } = setup();
        const fetchMock = stubGitHub('disabled_manually');
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await worker.scheduled({ scheduledTime: RUN * 1000 }, withToken(env));

        expect(calls(fetchMock)).toEqual([`GET ${WORKFLOW_URL}`]);
    });

    test('a failing GitHub API is logged and does not stop the retention', async () => {
        const { database, env } = setup();
        const old = NOW - 800 * DAY;
        snapshots(database, 1, old - DAY, old);
        pair(database, 1, 'sand', 'emerald', [[old - DAY, 1, 1], [old, 2, 1]]);
        const fetchMock = stubGitHub(500);
        const error = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });

        // Every slice once, in the retention hour
        for (let day = 0; day < 7; day++) {
            await worker.scheduled({ scheduledTime: (RETENTION_RUN + day * DAY) * 1000 }, withToken(env));
        }

        expect(fetchMock).toHaveBeenCalledTimes(7);
        expect(error).toHaveBeenCalledTimes(7);
        expect(database.rows('SELECT ts FROM price_point')).toEqual([{ ts: old }]);
    });
});
