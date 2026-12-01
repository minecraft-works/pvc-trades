/**
 * Unit tests for src/data-loader/startup-tracker.ts
 */
import { describe, expect, test } from 'vitest';

import { createStartupTracker } from './startup-tracker.js';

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
