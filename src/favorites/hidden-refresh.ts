/**
 * The shop data refresh while the tab is hidden, shared by the watchlist
 * price alerts and the flip alert (ADR-030, ADR-044): it runs while either
 * alert is on and system notifications work, since a hidden tab only
 * notifies that way.
 *
 * @module favorites/hidden-refresh
 */

import { ALERTS } from '../constants/thresholds.js';
import { isFlipAlertOn } from '../stores/flip-alert-store.js';
import { getNotificationState } from './alert-notifications.js';

/** The part of the data loader that sets the hidden refresh */
export interface HiddenRefreshTarget {
    /** Shop data refresh while the page is hidden; undefined pauses it */
    readonly setHiddenRefreshMs: (ms: number | undefined) => void;
}

/**
 * Refresh while hidden only while an alert is on and notifications work
 * @param dataLoader - The refresh to adjust
 * @param priceAlerts - Whether a watched item has price drop alerts on
 */
export function syncHiddenRefresh(dataLoader: HiddenRefreshTarget, priceAlerts: boolean): void {
    const alerting = priceAlerts || isFlipAlertOn();
    dataLoader.setHiddenRefreshMs(alerting && getNotificationState() === 'on' ? ALERTS.HIDDEN_REFRESH_MS : undefined);
}
