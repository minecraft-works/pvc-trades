/**
 * The flip alert's bell in the Flips dialog's header (ADR-044): turns the
 * alert for changes in the top 3 flips on or off. Turning it on confirms with
 * a toast, which offers to turn system notifications on (shared with the
 * watchlist price alerts, ADR-030) while they are off.
 *
 * @module dialogs/flip-alert-toggle
 */

import { html, type TemplateResult } from 'lit-html';

import { ALERTS } from '../constants/thresholds.js';
import { enableNotifications, getNotificationState, type NotificationState } from '../favorites/alert-notifications.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';

/** What the bell needs from its host */
export interface FlipAlertDeps {
    /** Whether the alert is on */
    readonly isOn: () => boolean;
    /** Turn the alert on or off */
    readonly setOn: (on: boolean) => void;
    /** Called after system notifications were turned on, to refresh in the background */
    readonly onNotificationsEnabled: () => void;
}

const LABEL = `Alert me when the top ${ALERTS.FLIP_TOP_COUNT} flips change`;

const RULE = `a flip enters or leaves the top ${ALERTS.FLIP_TOP_COUNT}`;

/**
 * The bell's tooltip: what it does while off, how alerts arrive while on
 * @param on - Whether the alert is on
 * @param state - System notifications
 * @returns Tooltip text
 */
function bellTitle(on: boolean, state: NotificationState): string {
    if (!on) { return LABEL; }
    switch (state) {
        case 'on': { return 'Alerts on — system notification with sound'; }
        case 'blocked': { return 'Alerts on — in this page only (notifications blocked)'; }
        default: { return 'Alerts on — in this page only'; }
    }
}

function confirmOn(state: NotificationState, enable: () => void): void {
    switch (state) {
        case 'on': {
            showToast({ message: `Flip alert on: a system notification with a sound when ${RULE}.` });
            return;
        }
        case 'off': {
            showToast({
                message: `Flip alert on: shown in this page when ${RULE}. Notifications tell you in the background too.`,
                action: { label: 'Enable notifications', run: enable },
            });
            return;
        }
        case 'blocked': {
            showToast({ message: 'Flip alert on, in this page only: notifications are blocked in the browser.' });
            return;
        }
        default: {
            showToast({ message: `Flip alert on: shown in this page when ${RULE}.` });
        }
    }
}

function bellTemplate(deps: FlipAlertDeps, rerender: () => void): TemplateResult {
    const on = deps.isOn();
    const state = getNotificationState();
    const enable = (): void => {
        // The permission prompt must come from this click (the toast's button)
        void enableNotifications().then(() => {
            deps.onNotificationsEnabled();
            rerender();
        });
    };
    const toggle = (): void => {
        deps.setOn(!on);
        rerender();
        if (!on) { confirmOn(state, enable); }
    };
    return html`<button type="button" class="icon-button flips-alert-toggle" aria-pressed="${on}"
        aria-label="${LABEL}" title="${bellTitle(on, state)}" @click=${toggle}>${extraIcon('bell')}</button>`;
}

/**
 * Render the bell into its place in the header
 * @param container - Its holder (its content is replaced)
 * @param deps - Alert switch and notification callback
 */
export function renderFlipAlertToggle(container: HTMLElement, deps: FlipAlertDeps): void {
    const rerender = (): void => { renderFlipAlertToggle(container, deps); };
    renderTemplate(bellTemplate(deps, rerender), container);
}
