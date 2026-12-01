import { describe, expect, test } from 'vitest';

import { isStaleTrend, nextTrendsFetchAt } from './trends-schedule.js';

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
/** A snapshot time, unix seconds */
const SNAPSHOT = 1_800_000_000 - (1_800_000_000 % 3600);
const SNAPSHOT_MS = SNAPSHOT * 1000;

describe('nextTrendsFetchAt', () => {
    test('waits for the next snapshot: an hour after the one shown, plus the job delay', () => {
        expect(nextTrendsFetchAt({ to: SNAPSHOT, now: SNAPSHOT_MS + 30 * MINUTE_MS, misses: 0 })).toBe(SNAPSHOT_MS + HOUR_MS + 22 * MINUTE_MS);
    });

    test('backs off 10, 20, then 30 minutes at most once the snapshot is overdue', () => {
        const now = SNAPSHOT_MS + 2 * HOUR_MS;
        expect([1, 2, 3, 6].map(misses => nextTrendsFetchAt({ to: SNAPSHOT, now, misses }) - now))
            .toEqual([10 * MINUTE_MS, 20 * MINUTE_MS, 30 * MINUTE_MS, 30 * MINUTE_MS]);
    });

    test('never waits more than an hour, however far ahead the snapshot seems', () => {
        expect(nextTrendsFetchAt({ to: SNAPSHOT + 5 * 3600, now: SNAPSHOT_MS, misses: 0 })).toBe(SNAPSHOT_MS + HOUR_MS);
    });

    test('without trends, retries after the back-off', () => {
        expect(nextTrendsFetchAt({ to: undefined, now: SNAPSHOT_MS, misses: 1 })).toBe(SNAPSHOT_MS + 10 * MINUTE_MS);
    });
});

describe('isStaleTrend', () => {
    test('trends are stale once their snapshot is more than two hours old', () => {
        expect(isStaleTrend(SNAPSHOT, SNAPSHOT_MS + 2 * HOUR_MS)).toBe(false);
        expect(isStaleTrend(SNAPSHOT, SNAPSHOT_MS + 2 * HOUR_MS + 1)).toBe(true);
    });
});