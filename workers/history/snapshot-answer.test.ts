import { describe, expect, test, vi } from 'vitest';

import { DAY, NOW, setup, snapshots } from '../../tests/helpers/history-fixtures.js';
import { buildResponse, numberOrUndefined } from './snapshot-answer.js';

const URL_OF = 'https://pvc-history.test/trends';

describe('answers per snapshot', () => {
    test('read the window of the current model\'s latest snapshots, with an entity tag per snapshot and shape', async () => {
        const { database } = setup();
        snapshots(database, 0, NOW - 20 * DAY);
        snapshots(database, 1, NOW - 10 * DAY, NOW);
        const load = vi.fn(() => Promise.resolve({ ok: true }));

        const response = await buildResponse(new Request(URL_OF), database, { days: 7, shape: 4, cacheControl: 'public, max-age=300', load });

        expect(load).toHaveBeenCalledWith({ to: NOW, from: NOW - 7 * DAY, start: NOW - 10 * DAY });
        expect(response.headers.get('ETag')).toBe(`"${String(NOW)}-1-s4"`);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
        expect(await response.json()).toEqual({ ok: true });
    });

    test('before any snapshot, the window is empty and the tag names snapshot 0; the cache lifetime defaults to 15 minutes', async () => {
        const { database } = setup();
        const load = vi.fn(() => Promise.resolve({}));

        const response = await buildResponse(new Request(URL_OF), database, { days: 30, load });

        expect(load).toHaveBeenCalledWith({ to: 0, from: 0, start: 0 });
        expect(response.headers.get('ETag')).toBe('"0-1"');
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=900, stale-while-revalidate=3600');
    });

    test('a current copy gets 304 without the body being read', async () => {
        const { database } = setup();
        snapshots(database, 1, NOW);
        const load = vi.fn(() => Promise.resolve({}));

        const response = await buildResponse(new Request(URL_OF, { headers: { 'If-None-Match': `W/"${String(NOW)}-1"` } }), database, { days: 0, load });

        expect(response.status).toBe(304);
        expect(load).not.toHaveBeenCalled();
    });

    test('a URL naming another snapshot is sent on to the latest\'s, uncached and without reading the body', async () => {
        const { database } = setup();
        snapshots(database, 1, NOW);
        const load = vi.fn(() => Promise.resolve({}));

        const response = await buildResponse(new Request(`${URL_OF}?x=1&at=5`), database, { days: 0, at: 5, load });

        expect(response.status).toBe(302);
        expect(response.headers.get('Location')).toBe(`${URL_OF}?x=1&at=${String(NOW)}`);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(load).not.toHaveBeenCalled();
    });

    test('finds the window in the snapshot index instead of scanning the snapshots', async () => {
        const { database } = setup();
        snapshots(database, 1, NOW);

        await buildResponse(new Request(URL_OF), database, { days: 7, load: () => Promise.resolve({}) });

        const windowQuery = database.executed.find(sql => sql.includes('FROM snapshot')) ?? '';
        const plan = database.rows(`EXPLAIN QUERY PLAN ${windowQuery}`).map(row => String(row['detail']));
        expect(plan.filter(detail => detail.startsWith('SCAN snapshot'))).toEqual([]);
        expect(plan.some(detail => detail.includes('COVERING INDEX snapshot_model_ts'))).toBe(true);
    });

    test('a column is a number only when it is a finite one', () => {
        expect(numberOrUndefined(3)).toBe(3);
        expect(numberOrUndefined(Number.NaN)).toBeUndefined();
        expect(numberOrUndefined('3')).toBeUndefined();
        expect(numberOrUndefined(null)).toBeUndefined();
    });
});
