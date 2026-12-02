/**
 * Unit tests for src/data-loader/startup-tracker.ts
 */
import { describe, expect, test } from 'vitest';

import { createStartupTracker, type StartupTracker } from './startup-tracker.js';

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

    test('a refresh before the load counts for nothing', async () => {
        const tracker = createStartupTracker();
        const state = watch(tracker);
        tracker.advance('fresh', false);
        await flush();
        expect(state.settled).toBe(false);
    });

    test('settles at once when it already has', async () => {
        const tracker = createStartupTracker();
        tracker.advance('fresh', true);
        await expect(tracker.whenFresh()).resolves.toBeUndefined();
    });
});
