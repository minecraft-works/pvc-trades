/**
 * Unit tests for src/data-loader/startup-tracker.ts
 */
import { describe, expect, test } from 'vitest';

import { createStartupTracker, type StartupTracker } from './startup-tracker.js';

const NOTHING = { showDashboard: false, saveSnapshot: false };

describe('startup tracker', () => {
    test('fresh data at load shows the dashboard and saves a snapshot, once', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('fresh', true)).toEqual({ showDashboard: true, saveSnapshot: true });
        expect(tracker.advance('fresh', false)).toEqual(NOTHING);
    });

    test('a stored copy at load waits for the refresh, which brings fresh data', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('stored', true)).toEqual(NOTHING);
        expect(tracker.advance('fresh', false)).toEqual({ showDashboard: true, saveSnapshot: true });
        expect(tracker.advance('fresh', false)).toEqual(NOTHING);
    });

    test.each(['stored', 'failed'] as const)('a %s refresh after a stored copy shows the dashboard without a snapshot', (source) => {
        const tracker = createStartupTracker();
        tracker.advance('stored', true);
        expect(tracker.advance(source, false)).toEqual({ showDashboard: true, saveSnapshot: false });
        expect(tracker.advance('failed', false)).toEqual(NOTHING);
    });

    test('the first fresh refresh after that saves the snapshot', () => {
        const tracker = createStartupTracker();
        tracker.advance('stored', true);
        tracker.advance('failed', false);
        expect(tracker.advance('fresh', false)).toEqual({ showDashboard: false, saveSnapshot: true });
        expect(tracker.advance('fresh', false)).toEqual(NOTHING);
    });

    test('refreshes before the load count for nothing', () => {
        const tracker = createStartupTracker();
        expect(tracker.advance('fresh', false)).toEqual(NOTHING);
        expect(tracker.advance('stored', true)).toEqual(NOTHING);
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
