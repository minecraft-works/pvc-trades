/**
 * System notifications for price alerts (ADR-030). Off until the user turns
 * them on with the button in the watchlist; permission is only requested in
 * that click, never on load. Loaded with the watchlist dialog or the price
 * alerts chunk, never in the initial bundle.
 *
 * @module favorites/alert-notifications
 */

import { STORAGE_KEYS } from '../constants/storage-keys.js';

/** Whether alerts may show system notifications */
export type NotificationState = 'on' | 'off' | 'blocked' | 'unsupported';

const ENABLED = 'on';

/** Same tag on every price alert notification, so a newer one replaces the previous one */
const NOTIFICATION_TAG = 'pvc-alert';

/** Set when the page itself cannot show notifications (Android without a service worker), for the rest of the visit */
const pageCannotNotify = { value: false };

/**
 * Whether price alerts show system notifications
 * @returns 'on' when allowed and turned on; 'blocked' when the browser denies them
 */
export function getNotificationState(): NotificationState {
    if (!('Notification' in globalThis) || pageCannotNotify.value) { return 'unsupported'; }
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
    /** Notifications with the same tag replace each other; the price alerts' tag by default */
    readonly tag?: string | undefined;
}

/**
 * Show a system notification. Through the app's service worker registration
 * when there is one (required on Android; its notificationclick handler opens
 * `data.url`), else with `new Notification`. Where that throws a TypeError
 * (Android without a service worker), notifications count as unsupported for
 * the rest of the visit. Names in the text come from a public feed:
 * notifications show them as plain text.
 * @param notification - Title, body, click URL and handler
 */
export async function showSystemNotification(notification: SystemNotification): Promise<void> {
    const { title, body, url, onClick } = notification;
    const options: NotificationOptions & { renotify: boolean } = {
        body,
        tag: notification.tag ?? NOTIFICATION_TAG,
        // A newer alert replaces the one before, and still makes the system's sound
        renotify: true,
        silent: false,
        icon: `${import.meta.env.BASE_URL}icons/app-192.png`,
        data: { url },
    };
    try {
        const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
        if (registration) {
            await registration.showNotification(title, options);
            return;
        }
    } catch (error) {
        console.warn('Failed to show the price alert notification:', error);
        return;
    }
    try {
        const shown = new Notification(title, options);
        shown.addEventListener('click', () => {
            globalThis.focus();
            shown.close();
            onClick();
        });
    } catch (error) {
        // Android: "Illegal constructor", only a service worker may show notifications
        if (error instanceof TypeError) { pageCannotNotify.value = true; }
        console.warn('Failed to show the price alert notification:', error);
    }
}
