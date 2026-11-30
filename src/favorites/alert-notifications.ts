/**
 * System notifications for price alerts (ADR-030). Off until the user turns
 * them on with the button in the watchlist; permission is only requested in
 * that click, never on load. Loaded with the watchlist dialog or the price
 * alerts chunk, never in the initial bundle.
 *
 * @module favorites/alert-notifications
 */

import { STORAGE_KEYS } from '../constants.js';

/** Whether alerts may show system notifications */
export type NotificationState = 'on' | 'off' | 'blocked' | 'unsupported';

const ENABLED = 'on';

/** Same tag on every alert notification, so a newer one replaces the previous one */
const NOTIFICATION_TAG = 'pvc-alert';

/**
 * Whether price alerts show system notifications
 * @returns 'on' when allowed and turned on; 'blocked' when the browser denies them
 */
export function getNotificationState(): NotificationState {
    if (!('Notification' in globalThis)) { return 'unsupported'; }
    if (Notification.permission === 'denied') { return 'blocked'; }
    try {
        return Notification.permission === 'granted' && localStorage.getItem(STORAGE_KEYS.ALERT_NOTIFY) === ENABLED ? 'on' : 'off';
    } catch {
        return 'off';
    }
}

/**
 * Turn system notifications on: asks for permission, so call it only from a click
 * @returns The state afterwards
 */
export async function enableNotifications(): Promise<NotificationState> {
    if (getNotificationState() === 'unsupported') { return 'unsupported'; }
    const permission = await Notification.requestPermission();
    try {
        if (permission === 'granted') { localStorage.setItem(STORAGE_KEYS.ALERT_NOTIFY, ENABLED); }
    } catch {
        // Storage unavailable: notifications stay off
    }
    return getNotificationState();
}

/** Turn system notifications off (the browser permission stays as it is) */
export function disableNotifications(): void {
    try {
        localStorage.removeItem(STORAGE_KEYS.ALERT_NOTIFY);
    } catch {
        // Storage unavailable
    }
}

/** A system notification to show */
export interface SystemNotification {
    readonly title: string;
    readonly body: string;
    /** Page to open on click: same origin, under the app's base path */
    readonly url: string;
    /** Runs on click when the page itself showed the notification */
    readonly onClick: () => void;
}

/**
 * Show a system notification. Through the service worker when one controls
 * the page (required on Android, where `new Notification()` throws; its
 * notificationclick handler opens `data.url`), else with `new Notification`.
 * Names in the text come from a public feed: notifications show them as plain text.
 * @param notification - Title, body, click URL and handler
 */
export async function showSystemNotification(notification: SystemNotification): Promise<void> {
    const { title, body, url, onClick } = notification;
    const options: NotificationOptions = {
        body,
        tag: NOTIFICATION_TAG,
        icon: `${import.meta.env.BASE_URL}icons/app-192.png`,
        data: { url },
    };
    try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            const registration = await navigator.serviceWorker.ready;
            await registration.showNotification(title, options);
            return;
        }
        const shown = new Notification(title, options);
        shown.addEventListener('click', () => {
            globalThis.focus();
            shown.close();
            onClick();
        });
    } catch (error) {
        console.warn('Failed to show the price alert notification:', error);
    }
}
