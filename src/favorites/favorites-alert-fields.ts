/**
 * Drop alert controls in the watchlist dialog (ADR-030, ADR-035): a watched
 * item's alert toggle, and the bar that turns system notifications on.
 *
 * @module favorites/favorites-alert-fields
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { ALERTS } from '../constants.js';
import type { FavoriteItem } from '../types.js';
import { disableNotifications, enableNotifications, getNotificationState } from './alert-notifications.js';
import { isAlerting } from './price-alerts.js';

const ALERT_TITLES = {
    on: 'Price drop alert on: click to turn it off',
    off: 'Price drop alert off: click to turn it on',
} as const;

/**
 * The alert toggle of a watched item's row
 * @param fav - The watched item
 * @returns Toggle button
 */
export function alertToggleTemplate(fav: FavoriteItem): TemplateResult {
    const on = isAlerting(fav);
    return html`<button type="button" class="alert-favorite ${on ? 'active' : ''}" data-item="${fav.itemName}"
        aria-pressed="${on}" aria-label="Price drop alert for ${fav.itemName}" title="${on ? ALERT_TITLES.on : ALERT_TITLES.off}">${on ? '🔔' : '🔕'}</button>`;
}

/** What the notifications bar needs */
export interface AlertsBarDeps {
    /** Whether any watched item has alerts on */
    readonly hasAlerts: () => boolean;
    /** Called after notifications were turned on or off */
    readonly onChange: () => void;
}

/**
 * Render the bar under the watchlist that explains the drop alerts and turns
 * system notifications on or off; shown while an item has alerts on
 * @param container - The bar element
 * @param deps - Alerts check and change callback
 */
export function renderAlertsBar(container: HTMLElement, deps: AlertsBarDeps): void {
    const state = getNotificationState();
    const rerender = (): void => {
        renderAlertsBar(container, deps);
        deps.onChange();
    };
    const enable = (): void => {
        // The permission prompt must come from this click
        void enableNotifications().then(rerender);
    };
    const disable = (): void => {
        disableNotifications();
        rerender();
    };
    const show = deps.hasAlerts();
    container.classList.toggle('hidden', !show);
    render(show ? alertsBarTemplate(state, enable, disable) : nothing, container);
}

function alertsBarTemplate(state: ReturnType<typeof getNotificationState>, enable: () => void, disable: () => void): TemplateResult {
    const rule = html`<p class="favorites-alerts-note">🔔 You get an alert when the cheapest price of a watched item drops by ${ALERTS.MIN_DROP_PCT}% or more.</p>`;
    if (state === 'unsupported') {
        return rule;
    }
    if (state === 'blocked') {
        return html`${rule}<p class="favorites-alerts-note">Notifications are blocked in browser settings. Alerts still show on this page.</p>`;
    }
    if (state === 'on') {
        return html`${rule}<p class="favorites-alerts-note">Notifications on: alerts also show while this tab is in the background.</p>
            <button type="button" class="favorites-notify-btn" @click=${disable}>Turn off notifications</button>`;
    }
    return html`${rule}<p class="favorites-alerts-note">Alerts show on this page. Get them while this tab is in the background too:</p>
        <button type="button" class="favorites-notify-btn" @click=${enable}>Enable notifications</button>`;
}
