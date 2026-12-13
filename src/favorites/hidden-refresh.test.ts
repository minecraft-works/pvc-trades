import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { ALERTS } from '../constants/thresholds.js';
import { syncHiddenRefresh } from './hidden-refresh.js';

/**
 * Stub what the alerts read: the browser's notification permission and the stored switches
 * @param permission - Notification permission
 * @param stored - localStorage entries
 */
function stubBrowser(permission: NotificationPermission, stored: Readonly<Record<string, string>>): void {
    const entries = new Map(Object.entries(stored));
    vi.stubGlobal('Notification', { permission });
    vi.stubGlobal('localStorage', { getItem: (key: string) => entries.get(key) ?? null });
}

/**
 * The hidden refresh that syncHiddenRefresh sets
 * @param priceAlerts - Whether a watched item has price drop alerts on
 * @returns The interval it set; undefined pauses the refresh
 */
function hiddenRefreshMs(priceAlerts: boolean): number | undefined {
    const setHiddenRefreshMs = vi.fn<(ms: number | undefined) => void>();
    syncHiddenRefresh({ setHiddenRefreshMs }, priceAlerts);
    expect(setHiddenRefreshMs).toHaveBeenCalledOnce();
    return setHiddenRefreshMs.mock.calls[0]?.[0];
}

const NOTIFY_ON = { [STORAGE_KEYS.ALERT_NOTIFY]: 'on' };

describe('syncHiddenRefresh', () => {
    beforeEach(() => { stubBrowser('granted', NOTIFY_ON); });
    afterEach(() => { vi.unstubAllGlobals(); });

    test('refreshes while hidden when price alerts are on and notifications work', () => {
        expect(hiddenRefreshMs(true)).toBe(ALERTS.HIDDEN_REFRESH_MS);
    });

    test('the flip alert alone keeps the hidden refresh', () => {
        stubBrowser('granted', { ...NOTIFY_ON, [STORAGE_KEYS.FLIP_ALERTS]: 'on' });
        expect(hiddenRefreshMs(false)).toBe(ALERTS.HIDDEN_REFRESH_MS);
    });

    test('pauses without an alert on', () => {
        expect(hiddenRefreshMs(false)).toBeUndefined();
    });

    test('pauses when notifications are blocked or not turned on: a hidden tab could not tell', () => {
        stubBrowser('denied', NOTIFY_ON);
        expect(hiddenRefreshMs(true)).toBeUndefined();
        stubBrowser('granted', {});
        expect(hiddenRefreshMs(true)).toBeUndefined();
    });
});
