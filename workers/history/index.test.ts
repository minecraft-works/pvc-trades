import { afterEach, describe, expect, test, vi } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import worker from './index.js';

const DAY = 86_400;
const NOW = 1_800_000_000 - (1_800_000_000 % 3600);
/** The hourly Cron's run in the retention hour (03:20 UTC) of the day of NOW */
const RETENTION_RUN = NOW - (NOW % DAY) + 3 * 3600 + 20 * 60;
const SITE = 'https://minecraft-works.github.io';
const ALLOWED_ORIGINS = `${SITE},http://localhost:5173`;
const REPOSITORY = 'minecraft-works/pvc-trades';
const WORKFLOW_URL = `https://api.github.com/repos/${REPOSITORY}/actions/workflows/history-snapshot.yml`;

interface TestEnv { DB: D1Stub; ALLOWED_ORIGINS: string; GITHUB_REPOSITORY: string; GITHUB_DISPATCH_TOKEN?: string }

function setup(): { database: D1Stub; env: TestEnv } {
    const database = createD1Stub(new URL('migrations', import.meta.url));
    return { database, env: { ALLOWED_ORIGINS, DB: database, GITHUB_REPOSITORY: REPOSITORY } };
}

function request(query: string, init: RequestInit = {}): Request {
    return new Request(`https://pvc-history.test/history?${query}`, { headers: { Origin: SITE }, ...init });
}

async function fetchJson(query: string, env: ReturnType<typeof setup>['env']): Promise<unknown> {
    const response = await worker.fetch(request(query), env);
    return response.json();
}

// Snapshots of a model at the given times
function snapshots(database: D1Stub, model: number, ...times: readonly number[]): void {
    for (const ts of times) {
        database.exec(`INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES (${String(ts)}, ${String(model)}, 100, 10, 1)`);
    }
}

// A pair with points `[ts, median, offers]` (min = median, shops = 2)
function pair(database: D1Stub, id: number, item: string, currency: string, points: readonly (readonly [number, number | null, number])[]): void {
    database.exec(`INSERT INTO pair(id, item, currency) VALUES (${String(id)}, '${item}', '${currency}')`);
    for (const [ts, median, offers] of points) {
        const value = median === null ? 'NULL' : String(median);
        database.exec(`INSERT INTO price_point VALUES (${String(id)}, ${String(ts)}, ${value}, ${value}, ${String(offers)}, 2)`);
    }
}

describe('history worker', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test.each([
        ['', 400],
        [`item=${'x'.repeat(129)}`, 400],
        ['item=elytra&currency=', 400],
        ['item=elytra&days=abc', 400],
        ['item=elytra&days=0', 400],
    ])('rejects the query "%s"', async (query, status) => {
        const { env } = setup();

        const response = await worker.fetch(request(query), env);

        expect(response.status).toBe(status);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });

    test('answers 404 for other paths and 405 for other methods', async () => {
        const { env } = setup();

        const root = await worker.fetch(new Request('https://pvc-history.test/'), env);
        expect(root.status).toBe(404);
        const post = await worker.fetch(request('item=elytra', { method: 'POST' }), env);
        expect(post.status).toBe(405);
        expect(post.headers.get('Allow')).toBe('GET, OPTIONS');
    });

    test('returns the window with the step that holds at its start, snapping days to a bucket', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - 40 * DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW - 40 * DAY, 10, 3], [NOW - 20 * DAY, 12, 4], [NOW - DAY, null, 0]]);

        const response = await worker.fetch(request('item=%20Elytra&currency=DIAMOND&days=5'), env);

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=900, stale-while-revalidate=3600');
        expect(await response.json()).toEqual({
            item: 'elytra', currency: 'diamond', from: NOW - 7 * DAY, to: NOW,
            points: [[NOW - 20 * DAY, 12, 12, 4, 2], [NOW - DAY, null, null, 0, 2]],
        });
    });

    test('leaves out points recorded under an older model', async () => {
        const { database, env } = setup();
        snapshots(database, 0, NOW - 20 * DAY);
        snapshots(database, 1, NOW - 10 * DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW - 20 * DAY, 99, 3], [NOW - 10 * DAY, 14, 3]]);

        const body = await fetchJson('item=elytra&currency=diamond', env);

        expect(body).toMatchObject({ points: [[NOW - 10 * DAY, 14, 14, 3, 2]] });
    });

    test('returns empty points for an unknown pair or before the first snapshot', async () => {
        const { database, env } = setup();

        expect(await fetchJson('item=elytra&currency=diamond', env)).toMatchObject({ points: [] });
        snapshots(database, 1, NOW);
        expect(await fetchJson('item=elytra&currency=diamond', env)).toMatchObject({ points: [] });
    });

    test('without a currency, returns the three currencies with the most offers now', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW - DAY, 14, 9]]);
        pair(database, 2, 'elytra', 'emerald', [[NOW - DAY, 500, 2]]);
        pair(database, 3, 'elytra', 'netherite ingot', [[NOW - DAY, 2, 5]]);
        pair(database, 4, 'elytra', 'gold ingot', [[NOW - DAY, 90, 1]]);
        pair(database, 5, 'elytra', 'iron ingot', [[NOW - DAY, 90, 20], [NOW, null, 0]]);

        const body = await fetchJson('item=elytra', env);

        expect(body).toMatchObject({ item: 'elytra', to: NOW });
        expect((body as { series: { currency: string }[] }).series.map(entry => entry.currency))
            .toEqual(['diamond', 'netherite ingot', 'emerald']);
    });

    test('answers 304 to a current validator without reading the series', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW, 14, 3]]);
        const first = await worker.fetch(request('item=elytra&currency=diamond'), env);
        const etag = first.headers.get('ETag') ?? '';
        database.executed.length = 0;

        const second = await worker.fetch(request('item=elytra&currency=diamond', { headers: { Origin: SITE, 'If-None-Match': `W/${etag}` } }), env);

        expect(etag).toBe(`"${String(NOW)}-1"`);
        expect(second.status).toBe(304);
        expect(database.executed).toHaveLength(1);
    });

    test('echoes allowed origins only, and always varies on Origin', async () => {
        const { env } = setup();

        const allowed = await worker.fetch(request('item=elytra'), env);
        const denied = await worker.fetch(request('item=elytra', { headers: { Origin: 'https://evil.example' } }), env);
        const preflight = await worker.fetch(request('item=elytra', { method: 'OPTIONS' }), env);

        expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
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

    test('finds the window in the snapshot index instead of scanning the snapshots', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW);

        await worker.fetch(request('item=elytra&currency=diamond'), env);

        const windowQuery = database.executed.find(sql => sql.includes('FROM snapshot')) ?? '';
        const plan = database.rows(`EXPLAIN QUERY PLAN ${windowQuery}`).map(row => String(row['detail']));
        expect(plan.filter(detail => detail.startsWith('SCAN snapshot'))).toEqual([]);
        expect(plan.some(detail => detail.includes('COVERING INDEX snapshot_model_ts'))).toBe(true);
    });

    test('retention keeps the point that holds at the cutoff, and old snapshots except each model\'s first', async () => {
        const { database, env } = setup();
        const old = NOW - 800 * DAY;
        snapshots(database, 0, old - DAY, old);
        snapshots(database, 1, old + DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[old - DAY, 9, 1], [old, 10, 1], [NOW - 100 * DAY, 12, 2], [NOW, 14, 3]]);
        pair(database, 2, 'sand', 'emerald', [[old - DAY, 1, 1], [old, 2, 1]]);

        // Every slice once
        for (let day = 0; day < 7; day++) {
            await worker.scheduled({ scheduledTime: (RETENTION_RUN + day * DAY) * 1000 }, env);
        }

        expect(database.rows('SELECT pair_id, ts FROM price_point ORDER BY pair_id, ts')).toEqual([
            { pair_id: 1, ts: old },
            { pair_id: 1, ts: NOW - 100 * DAY },
            { pair_id: 1, ts: NOW },
            { pair_id: 2, ts: old },
        ]);
        expect(database.rows('SELECT ts FROM snapshot ORDER BY ts').map(row => row['ts'])).toEqual([old - DAY, old + DAY, NOW]);
    });

    test('retention reaches every pair in seven days, including the highest id', async () => {
        const { database, env } = setup();
        const old = NOW - 800 * DAY;
        snapshots(database, 1, old - DAY, NOW);
        for (let id = 1; id <= 7; id++) {
            pair(database, id, `item ${String(id)}`, 'emerald', [[old - DAY, 1, 1], [old, 2, 1]]);
        }

        for (let day = 0; day < 7; day++) {
            await worker.scheduled({ scheduledTime: (RETENTION_RUN + day * DAY) * 1000 }, env);
        }

        expect(database.rows('SELECT count(*) AS n FROM price_point WHERE ts < ?1', old)).toEqual([{ n: 0 }]);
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

/**
 * Stub GitHub's API: the workflow is in `state`, every other call succeeds
 * @param state - Workflow state, or an HTTP status to fail the lookup with
 * @returns The fetch mock
 */
function stubGitHub(state: string | number): ReturnType<typeof vi.fn<typeof fetch>> {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
        if ((init?.method ?? 'GET') !== 'GET') { return Promise.resolve(new Response(undefined, { status: 204 })); }
        return Promise.resolve(typeof state === 'number' ? new Response('error', { status: state }) : Response.json({ state }));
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

describe('snapshot workflow keep-alive', () => {
    const HOUR = 3600;
    const RUN = NOW + 20 * 60;

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    test('a history without a snapshot for 3 hours turns the workflow on again when GitHub turned it off, and runs it', async () => {
        const { database, env } = setup();
        snapshots(database, 1, RUN - 4 * HOUR);
        const fetchMock = stubGitHub('disabled_inactivity');

        await worker.scheduled({ scheduledTime: RUN * 1000 }, { ...env, GITHUB_DISPATCH_TOKEN: 'token' });

        expect(calls(fetchMock)).toEqual([
            `GET ${WORKFLOW_URL}`,
            `PUT ${WORKFLOW_URL}/enable`,
            `POST ${WORKFLOW_URL}/dispatches`,
        ]);
        const dispatch = fetchMock.mock.calls[2]?.[1];
        expect(dispatch?.body).toBe(JSON.stringify({ ref: 'main' }));
        expect(new Headers(dispatch?.headers).get('Authorization')).toBe('Bearer token');
        expect(new Headers(dispatch?.headers).get('User-Agent')).not.toBeNull();
    });

    test('a current history, or no token, makes no GitHub request', async () => {
        const { database, env } = setup();
        const fetchMock = stubGitHub('disabled_inactivity');

        snapshots(database, 1, RUN - 2 * HOUR);
        await worker.scheduled({ scheduledTime: RUN * 1000 }, { ...env, GITHUB_DISPATCH_TOKEN: 'token' });
        await worker.scheduled({ scheduledTime: (RUN + 5 * HOUR) * 1000 }, env);

        expect(fetchMock).not.toHaveBeenCalled();
    });

    test.each(['active', 'disabled_manually'])('leaves a workflow that is %s alone', async (state) => {
        const { env } = setup();
        const fetchMock = stubGitHub(state);

        await worker.scheduled({ scheduledTime: RUN * 1000 }, { ...env, GITHUB_DISPATCH_TOKEN: 'token' });

        expect(calls(fetchMock)).toEqual([`GET ${WORKFLOW_URL}`]);
    });

    test('a failing GitHub API is logged and does not stop the retention', async () => {
        const { database, env } = setup();
        const old = NOW - 800 * DAY;
        snapshots(database, 1, old - DAY, old);
        pair(database, 1, 'sand', 'emerald', [[old - DAY, 1, 1], [old, 2, 1]]);
        stubGitHub(500);
        const error = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });

        // Every slice once, in the retention hour
        for (let day = 0; day < 7; day++) {
            await worker.scheduled({ scheduledTime: (RETENTION_RUN + day * DAY) * 1000 }, { ...env, GITHUB_DISPATCH_TOKEN: 'token' });
        }

        expect(error).toHaveBeenCalled();
        expect(database.rows('SELECT ts FROM price_point')).toEqual([{ ts: old }]);
    });
});
