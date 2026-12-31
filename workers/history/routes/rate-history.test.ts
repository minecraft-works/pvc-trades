import { describe, expect, test } from 'vitest';

import { createD1Stub } from '../../../tests/helpers/d1-stub.js';
import worker from '../index.js';

const SITE = 'https://minecraft-works.github.io';
const HOUR = 3600;
const DAY = 86_400;
const TS = 1_800_000_000 - (1_800_000_000 % HOUR);

function setup(): { database: ReturnType<typeof createD1Stub>; env: { DB: ReturnType<typeof createD1Stub>; ALLOWED_ORIGINS: string } } {
    const database = createD1Stub(new URL('../migrations', import.meta.url));
    return { database, env: { DB: database, ALLOWED_ORIGINS: SITE } };
}

function request(path: string, headers: Record<string, string> = {}): Request {
    return new Request(`https://pvc-history.test${path}`, { headers });
}

describe('GET /rate-history', () => {
    test('returns 400 when from, to, or days is invalid', async () => {
        const { env } = setup();
        const missingAll = await worker.fetch(request('/rate-history'), env);
        const missingTo = await worker.fetch(request('/rate-history?from=diamond'), env);
        const badDays = await worker.fetch(request('/rate-history?from=diamond&to=emerald&days=0'), env);
        expect([missingAll.status, missingTo.status, badDays.status]).toEqual([400, 400, 400]);
    });

    test('returns empty points before any snapshot exists', async () => {
        const { env } = setup();
        const response = await worker.fetch(request('/rate-history?from=diamond&to=emerald&days=30'), env);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({
            from: 'diamond', to: 'emerald', start: 0, end: 0, points: [],
        });
    });

    test('returns the holding step before the window and points inside it', async () => {
        const { database, env } = setup();
        database.exec(`INSERT INTO snapshot(ts, model, trades, pairs, changed) VALUES
            (${String(TS - 40 * DAY)}, 1, 100, 10, 10),
            (${String(TS)}, 1, 100, 10, 10)`);
        database.exec(`INSERT INTO rate_point(from_currency, to_currency, ts, buy, sell) VALUES
            ('playtime certificate [efficiency 1]', 'emerald', ${String(TS - 35 * DAY)}, 3000, 2000),
            ('playtime certificate [efficiency 1]', 'emerald', ${String(TS - 10 * DAY)}, 2800, 1900),
            ('playtime certificate [efficiency 1]', 'emerald', ${String(TS - 2 * DAY)}, 2600, null)`);

        const response = await worker.fetch(
            request('/rate-history?from=Playtime+Certificate+%5BEfficiency+1%5D&to=Emerald&days=30', { Origin: SITE }),
            env
        );
        expect(response.status).toBe(200);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
        await expect(response.json()).resolves.toEqual({
            from: 'playtime certificate [efficiency 1]',
            to: 'emerald',
            start: TS - 30 * DAY,
            end: TS,
            points: [
                [TS - 35 * DAY, 3000, 2000],
                [TS - 10 * DAY, 2800, 1900],
                [TS - 2 * DAY, 2600, null],
            ],
        });
    });
});
