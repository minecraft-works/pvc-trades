import { describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import worker from './index.js';

const HOUR = 3600;
const DAY = 86_400;
const BASE = 1_800_000_000 - (1_800_000_000 % HOUR);
const SITE = 'https://minecraft-works.github.io';
const RETENTION_RUN = BASE - (BASE % DAY) + 3 * HOUR + 20 * 60;

/** The Worker keeps the latest answer per snapshot in memory: each test gets its own snapshot time */
let snapshotHour = 0;
function nextSnapshot(): number {
    snapshotHour += 1;
    return BASE + snapshotHour * HOUR;
}

function setup(): { database: D1Stub; env: TestEnv } {
    const database = createD1Stub(new URL('migrations', import.meta.url));
    return { database, env: { DB: database, ALLOWED_ORIGINS: SITE } };
}

function newTradesRequest(init: RequestInit = {}, path = '/new-trades'): Request {
    return new Request(`https://pvc-history.test${path}`, { headers: { Origin: SITE }, ...init });
}

function snapshot(database: D1Stub, ts: number, model = 1): void {
    database.exec(`INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES (${String(ts)}, ${String(model)}, 100, 10, 1)`);
}

function seen(database: D1Stub, key: string, firstSeen: number, goneAt?: number): void {
    database.exec(`INSERT INTO trade_seen(key, first_seen, gone_at) VALUES ('${key}', ${String(firstSeen)}, ${goneAt === undefined ? 'NULL' : String(goneAt)})`);
}

describe('new trades', () => {
    test('lists the trades in stock first seen in the 24 hours up to the latest snapshot, sorted', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshot(database, now - HOUR);
        snapshot(database, now);
        seen(database, 'b,new this hour', now);
        seen(database, 'a,new a day ago', now - DAY + HOUR);
        seen(database, 'exactly a day old', now - DAY);
        seen(database, 'baseline', 0);
        seen(database, 'new but gone', now - HOUR, now);
        seen(database, 'in a run after the snapshot', now + HOUR);

        const response = await worker.fetch(newTradesRequest(), env);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ since: now - DAY, to: now, keys: ['a,new a day ago', 'b,new this hour'] });
    });

    test('is empty before the first snapshot of the model', async () => {
        const { database, env } = setup();
        snapshot(database, nextSnapshot(), 0);
        seen(database, 'x', BASE);

        const response = await worker.fetch(newTradesRequest(), env);

        expect(await response.json()).toEqual({ since: 0, to: 0, keys: [] });
    });

    test('is cacheable per snapshot for a few minutes, answers 304 to a current validator, and reads the trades once per snapshot', async () => {
        const { database, env } = setup();
        const now = nextSnapshot();
        snapshot(database, now);
        seen(database, 'x', now);
        const first = await worker.fetch(newTradesRequest(), env);
        const etag = first.headers.get('ETag') ?? '';

        const again = await worker.fetch(newTradesRequest({ headers: { Origin: 'http://localhost:5173' } }), env);
        const revalidated = await worker.fetch(newTradesRequest({ headers: { Origin: SITE, 'If-None-Match': `W/${etag}` } }), env);

        expect(first.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=60');
        expect(first.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
        expect(first.headers.get('Access-Control-Expose-Headers')).toBe('Date');
        expect(first.headers.get('Vary')).toBe('Origin');
        expect(etag).toBe(`"${String(now)}-1"`);
        expect(await again.json()).toEqual({ since: now - DAY, to: now, keys: ['x'] });
        expect(revalidated.status).toBe(304);
        expect(database.executed.filter(sql => sql.includes('FROM trade_seen'))).toHaveLength(1);
    });

    test('rejects a query string, other paths and methods', async () => {
        const { env } = setup();

        const query = await worker.fetch(newTradesRequest({}, '/new-trades?v=2'), env);
        const path = await worker.fetch(newTradesRequest({}, '/new-trades/x'), env);
        const post = await worker.fetch(newTradesRequest({ method: 'POST' }), env);

        expect(query.status).toBe(400);
        expect(query.headers.get('Cache-Control')).toBe('no-store');
        expect(path.status).toBe(404);
        expect(post.status).toBe(405);
    });

    test('seeks to the window in the covering index instead of scanning the trades', async () => {
        const { database, env } = setup();
        snapshot(database, nextSnapshot());

        await worker.fetch(newTradesRequest(), env);

        const query = database.executed.find(sql => sql.includes('FROM trade_seen')) ?? '';
        const plan = database.rows(`EXPLAIN QUERY PLAN ${query}`).map(row => String(row['detail']));
        expect(plan.filter(detail => detail.startsWith('SCAN'))).toEqual([]);
        expect(plan.some(detail => detail.startsWith('SEARCH trade_seen USING COVERING INDEX trade_seen_present'))).toBe(true);
    });

    test('reads only the window, however many trades are older or gone', async () => {
        const { database, env } = setup();
        const few = await timeNewTrades(database, env);
        // 200,000 trades in stock since long ago, and as many gone
        database.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200000)
            INSERT INTO trade_seen SELECT 'old ' || i, ${String(BASE - 10 * DAY)} + i % 1000, NULL FROM n`);
        database.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200000)
            INSERT INTO trade_seen SELECT 'gone ' || i, ${String(BASE)}, ${String(BASE)} FROM n`);

        const many = await timeNewTrades(database, env);

        // Each timing adds a new trade per snapshot
        expect(few.keys).toBe(5);
        expect(many.keys).toBe(10);
        expect(many.ms).toBeLessThan(few.ms * 3 + 5);
    });

    test('retention seeks the trades that went long ago in the index, whatever else is recorded', async () => {
        const { database, env } = setup();
        seen(database, 'gone', 0, RETENTION_RUN - 40 * DAY);
        seen(database, 'in stock', 0);
        await worker.scheduled({ scheduledTime: RETENTION_RUN * 1000 }, env);

        const query = database.executed.find(sql => sql.startsWith('DELETE FROM trade_seen')) ?? '';
        const plan = database.rows(`EXPLAIN QUERY PLAN ${query}`).map(row => String(row['detail']));

        expect(plan.filter(detail => detail.startsWith('SCAN trade_seen') && !detail.includes('INDEX'))).toEqual([]);
        expect(plan.some(detail => detail.includes('trade_seen_gone'))).toBe(true);
    });

    test('retention deletes the trades gone for more than 30 days, in the retention hour only', async () => {
        const { database, env } = setup();
        const now = RETENTION_RUN - (RETENTION_RUN % HOUR);
        seen(database, 'gone 31 days ago', 0, now - 31 * DAY);
        seen(database, 'gone 29 days ago', now - 40 * DAY, now - 29 * DAY);
        seen(database, 'in stock', 0);

        await worker.scheduled({ scheduledTime: (RETENTION_RUN + HOUR) * 1000 }, env);
        expect(database.rows('SELECT count(*) AS n FROM trade_seen')).toEqual([{ n: 3 }]);
        await worker.scheduled({ scheduledTime: RETENTION_RUN * 1000 }, env);

        expect(database.rows('SELECT key FROM trade_seen ORDER BY key').map(row => row['key'])).toEqual(['gone 29 days ago', 'in stock']);
    });
});

/** Bindings of the Worker under test */
interface TestEnv { DB: D1Stub; ALLOWED_ORIGINS: string }

/**
 * Time `/new-trades` at five new snapshots (so the Worker's in-memory answer never
 * answers), keeping the fastest; a few new trades in each window
 * @param database - Database
 * @param env - Bindings
 * @returns Fastest time in ms and the number of keys in the last answer
 */
async function timeNewTrades(database: D1Stub, env: TestEnv): Promise<{ ms: number; keys: number }> {
    let ms = Number.POSITIVE_INFINITY;
    let keys = 0;
    for (let round = 0; round < 5; round++) {
        const now = nextSnapshot();
        snapshot(database, now);
        seen(database, `new at ${String(now)}`, now);
        const started = performance.now();
        const response = await worker.fetch(newTradesRequest(), env);
        ms = Math.min(ms, performance.now() - started);
        keys = (await response.json() as { keys: string[] }).keys.length;
    }
    return { ms, keys };
}
