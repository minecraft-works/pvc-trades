import { afterEach, describe, expect, test, vi } from 'vitest';

import type { VisibilitySource } from '../polling/visibility-poller.js';
import { followSnapshots, serverTimeOf, type SnapshotAnswer } from './snapshot-updates.js';

const HOUR = 3600;
const HOUR_MS = HOUR * 1000;
const MINUTE_MS = 60_000;
/** A snapshot time, unix seconds */
const SNAPSHOT = 1_800_000_000 - (1_800_000_000 % HOUR);

const visible: VisibilitySource = { visibilityState: 'visible', addEventListener: () => { /* Always visible */ }, removeEventListener: () => { /* Always visible */ } };

function at(to: number, serverTime?: number): SnapshotAnswer {
    return { to, serverTime };
}

/**
 * Follow the snapshots with an answer the test can change
 * @param first - The first answer
 * @param maxAgeMs - Oldest snapshot shown
 * @returns The loader, what it was told, and controls
 */
function follow(first: SnapshotAnswer | undefined, maxAgeMs = 2 * HOUR_MS): {
    load: ReturnType<typeof vi.fn<() => Promise<SnapshotAnswer | undefined>>>;
    changes: (SnapshotAnswer | undefined)[];
    misses: () => number;
    setAnswer: (answer: SnapshotAnswer | undefined) => void;
    stop: () => void;
} {
    let answer = first;
    let misses = 0;
    const changes: (SnapshotAnswer | undefined)[] = [];
    const load = vi.fn(() => Promise.resolve(answer));
    const poller = followSnapshots({
        load, maxAgeMs, document: visible,
        onChange: (change) => { changes.push(change); },
        onMiss: () => { misses++; },
    });
    return { load, changes, misses: () => misses, setAnswer: (next) => { answer = next; }, stop: poller.stop };
}

describe('serverTimeOf', () => {
    test('reads the Date header in milliseconds', () => {
        const response = new Response(undefined, { headers: { Date: 'Wed, 01 Jan 2031 12:00:00 GMT' } });
        expect(serverTimeOf(response)).toBe(Date.UTC(2031, 0, 1, 12));
    });

    test('is undefined without a valid Date header', () => {
        expect(serverTimeOf(new Response())).toBeUndefined();
        expect(serverTimeOf(new Response(undefined, { headers: { Date: 'soon' } }))).toBeUndefined();
    });
});

describe('followSnapshots', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('fetches at once, then not again until the next snapshot should be in', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 + 30 * MINUTE_MS });
        const feed = follow(at(SNAPSHOT));
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.load).toHaveBeenCalledTimes(1);
        expect(feed.changes).toEqual([at(SNAPSHOT)]);

        // Due at the next hour plus the snapshot delay (22 minutes)
        await vi.advanceTimersByTimeAsync(50 * MINUTE_MS);
        expect(feed.load).toHaveBeenCalledTimes(1);
        feed.setAnswer(at(SNAPSHOT + HOUR));
        await vi.advanceTimersByTimeAsync(3 * MINUTE_MS);
        expect(feed.load).toHaveBeenCalledTimes(2);
        expect(feed.changes).toEqual([at(SNAPSHOT), at(SNAPSHOT + HOUR)]);
        feed.stop();
    });

    test('counts a failure, an unchanged and an older answer as misses', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 + 90 * MINUTE_MS });
        const feed = follow(at(SNAPSHOT));
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.changes).toEqual([at(SNAPSHOT)]);

        // The next snapshot is overdue: the retries wait 10, then 20 minutes
        feed.setAnswer(undefined);
        await vi.advanceTimersByTimeAsync(10 * MINUTE_MS);
        feed.setAnswer(at(SNAPSHOT - HOUR));
        await vi.advanceTimersByTimeAsync(20 * MINUTE_MS);
        expect(feed.load).toHaveBeenCalledTimes(3);
        expect(feed.misses()).toBe(2);
        expect(feed.changes).toEqual([at(SNAPSHOT)]);
        feed.stop();
    });

    test('drops the answer shown once it is too old', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 + 90 * MINUTE_MS });
        const feed = follow(at(SNAPSHOT));
        await vi.advanceTimersByTimeAsync(0);
        feed.setAnswer(undefined);

        await vi.advanceTimersByTimeAsync(31 * MINUTE_MS);
        expect(feed.changes).toEqual([at(SNAPSHOT), undefined]);
        feed.stop();
    });

    test('does not show an answer that is already too old', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 + 3 * HOUR_MS });
        const feed = follow(at(SNAPSHOT));
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.changes).toEqual([]);
        expect(feed.misses()).toBe(1);
        feed.stop();
    });

    test('times by the server clock, so a client clock hours ahead still shows a fresh answer', async () => {
        vi.useFakeTimers({ now: SNAPSHOT * 1000 + 5 * HOUR_MS });
        const fresh = at(SNAPSHOT, SNAPSHOT * 1000 + 30 * MINUTE_MS);
        const feed = follow(fresh);
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.changes).toEqual([fresh]);
        feed.stop();
    });
});
