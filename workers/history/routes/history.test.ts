import { describe, expect, test } from 'vitest';

import { compareModelStarts, DAY, type HistoryBindings,historyRequest, hourlyHistory, NOW, pair, setup, snapshots } from '../../../tests/helpers/history-fixtures.js';
import { respondHistory } from './history.js';

async function fetchJson(query: string, env: HistoryBindings): Promise<unknown> {
    const response = await respondHistory(historyRequest(query), env);
    return response.json();
}

describe('GET /history', () => {
    test.each([
        [''],
        [`item=${'x'.repeat(129)}`],
        ['item=elytra&currency='],
        ['item=elytra&days=abc'],
        ['item=elytra&days=0'],
        ['item=elytra&at=-1'],
        ['item=elytra&at=1e9'],
    ])('rejects the query "%s"', async (query) => {
        const { env } = setup();

        const response = await respondHistory(historyRequest(query), env);

        expect(response.status).toBe(400);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });

    test('returns the window with the step that holds at its start, snapping days to a bucket', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - 40 * DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW - 40 * DAY, 10, 3], [NOW - 20 * DAY, 12, 4], [NOW - DAY, null, 0]]);

        const response = await respondHistory(historyRequest('item=%20Elytra&currency=DIAMOND&days=5'), env);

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
        expect(await fetchJson('item=elytra', env)).toMatchObject({ series: [] });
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
        const first = await respondHistory(historyRequest('item=elytra&currency=diamond'), env);
        const etag = first.headers.get('ETag') ?? '';
        database.executed.length = 0;

        const second = await respondHistory(historyRequest('item=elytra&currency=diamond', { headers: { 'If-None-Match': `W/${etag}` } }), env);

        expect(etag).toBe(`"${String(NOW)}-1"`);
        expect(second.status).toBe(304);
        expect(database.executed).toHaveLength(1);
    });

    test('a URL naming the latest snapshot gets its answer; another snapshot is sent on to it, uncached and without reading the points', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - DAY, NOW);
        pair(database, 1, 'elytra', 'diamond', [[NOW - DAY, 14, 3]]);
        const plain = await fetchJson('item=elytra&currency=diamond', env);
        database.executed.length = 0;

        const older = await respondHistory(historyRequest(`item=elytra&currency=diamond&at=${String(NOW - 3600)}`), env);
        const madeUp = await respondHistory(historyRequest('item=elytra&currency=diamond&at=123'), env);
        const reads = [...database.executed];
        const latest = await respondHistory(historyRequest(`item=elytra&currency=diamond&at=${String(NOW)}`), env);

        for (const redirect of [older, madeUp]) {
            expect(redirect.status).toBe(302);
            expect(redirect.headers.get('Location')).toBe(`https://pvc-history.test/history?item=elytra&currency=diamond&at=${String(NOW)}`);
            expect(redirect.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(reads.filter(sql => sql.includes('price_point'))).toEqual([]);
        expect(latest.status).toBe(200);
        expect(latest.headers.get('Cache-Control')).toBe('public, max-age=900, stale-while-revalidate=3600');
        expect(await latest.json()).toEqual(plain);
    });

    test('the history of a pair reads only its window, however long the history before it', async () => {
        const { database, env } = setup();
        snapshots(database, 1, NOW - 30 * DAY, NOW);
        const early = hourlyHistory(database, { pairs: 1, points: 400_000, until: NOW });

        const times = await compareModelStarts(database, early, () => respondHistory(historyRequest('item=item%201&currency=diamond&days=7'), env));

        expect(times.bodies[0]).toEqual(times.bodies[1]);
        expect(times.long).toBeLessThan(times.short * 3 + 5);
    });
});
