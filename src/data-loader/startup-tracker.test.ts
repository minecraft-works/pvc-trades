/**
 * Unit tests for src/data-loader/startup-tracker.ts
 */
import { describe, expect, test } from 'vitest';

import { createStartupTracker, type StartupTracker } from './startup-tracker.js';

describe('startup tracker', () => {
    test('fresh data at load shows the dashboard and saves a snapshot, once', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('fresh', true)).toEqual({ saveSnapshot: true });
        expect(tracker.advance('fresh', false)).toBeUndefined();
    });

    test('a stored copy at load waits for the refresh, which brings fresh data', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('stored', true)).toBeUndefined();
        expect(tracker.advance('fresh', false)).toEqual({ saveSnapshot: true });
        expect(tracker.advance('fresh', false)).toBeUndefined();
    });

    test.each(['stored', 'failed'] as const)('a %s refresh after a stored copy shows the dashboard without a snapshot', (source) => {
        const tracker = createStartupTracker();
        tracker.advance('stored', true);
        expect(tracker.advance(source, false)).toEqual({ saveSnapshot: false });
        expect(tracker.advance('fresh', false)).toBeUndefined();
    });

    test('refreshes before the load count for nothing', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('fresh', false)).toBeUndefined();
        expect(tracker.advance('stored', true)).toBeUndefined();
    });
});

/**
 * Let settled promises run their callbacks
 * @returns Promise that settles after the pending callbacks
 */
function flush(): Promise<void> {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

/**
 * Track whether a tracker's `whenFresh()` has settled
 * @param tracker - Tracker
 * @returns Object whose `settled` turns true when it has
 */
function watch(tracker: StartupTracker): { settled: boolean } {
    const state = { settled: false };
    void tracker.whenFresh().then(() => { state.settled = true; });
    return state;
}

describe('whenFresh', () => {
    test('settles at a load with fresh data', async () => {
        const tracker = createStartupTracker();
        const state = watch(tracker);
        await flush();
        expect(state.settled).toBe(false);
        tracker.advance('fresh', true);
        await flush();
        expect(state.settled).toBe(true);
    });

    test.each(['fresh', 'stored', 'failed'] as const)('after a stored copy, settles once the first refresh is %s', async (source) => {
        const tracker = createStartupTracker();
        const state = watch(tracker);
        tracker.advance('stored', true);
        await flush();
        expect(state.settled).toBe(false);
        tracker.advance(source, false);
        await flush();
        expect(state.settled).toBe(true);
    });

    test('settles at once when it already has', async () => {
        const tracker = createStartupTracker();
        tracker.advance('fresh', true);
        await expect(tracker.whenFresh()).resolves.toBeUndefined();
    });
});
