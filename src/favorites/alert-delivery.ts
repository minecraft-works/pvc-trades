/**
 * How an alert reaches the player, for the watchlist price alerts and the
 * flip alert: a toast, a sound and, when system notifications are on, a
 * system notification, whether or not the tab is in front. Part of the alert
 * chunks only (ADR-021).
 *
 * @module favorites/alert-delivery
 */

// Already on demand here, so the toast view directly: showToast (toast.ts) would pull its code into the initial bundle
import { showToastNow } from '../rendering/toast-view.js';
import { getNotificationState, showSystemNotification } from './alert-notifications.js';
import { playAlertSound } from './alert-sound.js';
import type { AlertText } from './price-alerts.js';

/** What to announce */
export interface AlertDelivery {
    readonly text: AlertText;
    /** Page a system notification opens: same origin, under the app's base path */
    readonly url: string;
    /** Notifications with the same tag replace each other; the price alerts' tag by default */
    readonly tag?: string | undefined;
    /** Show what the alert is about (the toast's "Show", a notification click in this page) */
    readonly show: () => void;
    /** Called once the system notification was handled, e.g. to stop refreshing while hidden where the page cannot show one */
    readonly onSystemNotification: () => void;
}

/**
 * Announce an alert: a toast (kept until dismissed while the tab is hidden),
 * the alert sound, and a system notification while those are on
 * @param delivery - Text, target and callbacks
 */
export function deliverAlert(delivery: AlertDelivery): void {
    const { text, url, tag, show, onSystemNotification } = delivery;
    showToastNow({
        message: text.message,
        tone: 'alert',
        action: { label: 'Show', run: show },
        // Still there on return to the tab
        ...(document.visibilityState === 'hidden' && { timeoutMs: 0 }),
    });
    playAlertSound();
    if (getNotificationState() === 'on') {
        void showSystemNotification({ title: text.title, body: text.body, onClick: show, url, tag }).then(onSystemNotification);
    }
}
