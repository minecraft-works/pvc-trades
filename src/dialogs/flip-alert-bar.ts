/**
 * The flip alert's switch at the top of the Flips dialog (ADR-044): turns the
 * alert for changes in the top 3 flips on or off, and offers to turn system
 * notifications on (shared with the watchlist price alerts, ADR-030).
 *
 * @module dialogs/flips-alert-bar
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { ALERTS } from '../constants.js';
import { enableNotifications, getNotificationState, type NotificationState } from '../favorites/alert-notifications.js';
import { extraIcon } from '../rendering/icons-extra.js';

/** What the bar needs from its host */
export interface FlipAlertDeps {
    /** Whether the alert is on */
    readonly isOn: () => boolean;
    /** Turn the alert on or off */
    readonly setOn: (on: boolean) => void;
    /** Called after system notifications were turned on, to refresh in the background */
    readonly onNotificationsEnabled: () => void;
}

const RULE = `a flip enters or leaves the top ${ALERTS.FLIP_TOP_COUNT}`;

function noteText(on: boolean, state: NotificationState): string {
    if (!on) { return `Get told when ${RULE}.`; }
    switch (state) {
        case 'on': { return 'Notifications on: also as a system notification, with a sound, in the background too.'; }
        case 'blocked': { return 'Notifications are blocked in the browser, so they show on this page only.'; }
        default: { return 'They show on this page only.'; }
    }
}

function barTemplate(deps: FlipAlertDeps, rerender: () => void): TemplateResult {
    const on = deps.isOn();
    const state = getNotificationState();
    const toggle = (): void => {
        deps.setOn(!on);
        rerender();
    };
    const enable = (): void => {
        // The permission prompt must come from this click
        void enableNotifications().then(() => {
            deps.onNotificationsEnabled();
            rerender();
        });
    };
    const enableButton = on && state === 'off'
        ? html`<button type="button" class="dialog-button flips-notify-btn" @click=${enable}>Enable notifications</button>`
        : nothing;
    return html`<button type="button" class="dialog-button flips-alert-toggle ${on ? 'active' : ''}" aria-pressed="${on}"
            title="${on ? 'Alert on: click to turn it off' : 'Alert off: click to turn it on'}" @click=${toggle}>
            ${extraIcon(on ? 'bell' : 'bellOff')} Alert me when the top ${ALERTS.FLIP_TOP_COUNT} changes</button>
        <p class="flips-alert-note">${noteText(on, state)}</p>
        ${enableButton}`;
}

/**
 * Render the bar into its container
 * @param container - The bar element (its content is replaced)
 * @param deps - Alert switch and notification callback
 */
export function renderFlipAlertBar(container: HTMLElement, deps: FlipAlertDeps): void {
    const rerender = (): void => { renderFlipAlertBar(container, deps); };
    render(barTemplate(deps, rerender), container);
}
