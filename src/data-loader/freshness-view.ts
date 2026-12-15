/**
 * The note under the search fields that tells how current the shop data is.
 *
 * @module data-loader/freshness-view
 */

import { formatDataTime, type FreshnessState, freshnessText } from './data-source.js';

/**
 * Show when the shop data was last updated, whether the latest refresh
 * failed, or that the service worker's stored copy is shown while offline
 * @param state - Fresh, refresh failed (older data shown), or offline
 * @param updated - When the data shown was loaded or stored; nothing is shown before the first load
 */
export function showFreshness(state: FreshnessState, updated: Readonly<Date> | undefined): void {
    const element = document.querySelector('#data-freshness');
    if (!element || !updated) { return; }
    element.textContent = freshnessText(state, formatDataTime(updated, Date.now()));
    element.classList.toggle('stale', state === 'stale');
    element.classList.toggle('offline', state === 'offline');
}
