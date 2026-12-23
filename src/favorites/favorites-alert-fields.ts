/**
 * Drop alert controls in the watchlist dialog (ADR-030, ADR-035): a watched
 * item's alert toggle, and the bar that turns system notifications on.
 *
 * @module favorites/favorites-alert-fields
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { ALERTS } from '../constants/thresholds.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { disableNotifications, enableNotifications, getNotificationState } from './alert-notifications.js';
import type { FavoriteItem } from './favorite-item.js';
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
    return html`<button type="button" class="icon-button alert-favorite ${on ? 'active' : ''}" data-item="${fav.itemName}"
        aria-pressed="${on}" aria-label="Price drop alert for ${fav.itemName}" title="${on ? ALERT_TITLES.on : ALERT_TITLES.off}">${extraIcon(on ? 'bell' : 'bellOff')}</button>`;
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
    renderTemplate(show ? alertsBarTemplate(state, enable, disable) : nothing, container);
}

function alertsBarTemplate(state: ReturnType<typeof getNotificationState>, enable: () => void, disable: () => void): TemplateResult {
    const rule = `Alerts when a watched item's cheapest price drops by ${ALERTS.MIN_DROP_PCT}% or more.`;
    const text = (detail?: string): TemplateResult => html`<p class="dialog-summary favorites-alerts-note">${[rule, detail].filter(Boolean).join(' ')}</p>`;
    if (state === 'unsupported') {
        return text();
    }
    if (state === 'blocked') {
        return text('Notifications are blocked in the browser, so they show on this page only.');
    }
    if (state === 'on') {
        return html`${text('Notifications on: also as a system notification, with a sound, in the background too.')}
            <button type="button" class="dialog-button favorites-notify-btn" @click=${disable}>Turn off notifications</button>`;
    }
    return html`${text('They show on this page only.')}
        <button type="button" class="dialog-button favorites-notify-btn" @click=${enable}>Enable notifications</button>`;
}
