/**
 * Whether the flip alert is on (ADR-044), kept in localStorage so it stays on
 * across visits. Off until the player turns it on in the Flips dialog. Plain
 * functions rather than a class, so the initial bundle only holds the read
 * (the page checks it after every data change) and not the write.
 *
 * @module stores/flip-alert-store
 */

import { STORAGE_KEYS } from '../constants/storage-keys.js';

const ON = 'on';

const listeners: (() => void)[] = [];

/**
 * Whether a change in the best flips alerts
 * @returns True when the player turned the alert on
 */
export function isFlipAlertOn(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEYS.FLIP_ALERTS) === ON;
    } catch {
        return false;
    }
}

/**
 * Register a callback for when the alert is turned on or off (device sync, ADR-045)
 * @param listener - Called after every change
 */
export function onFlipAlertChange(listener: () => void): void {
    listeners.push(listener);
}

/**
 * Turn the alert on or off; without storage it stays off
 * @param on - Whether to alert
 */
export function setFlipAlertOn(on: boolean): void {
    try {
        if (on) {
            localStorage.setItem(STORAGE_KEYS.FLIP_ALERTS, ON);
        } else {
            localStorage.removeItem(STORAGE_KEYS.FLIP_ALERTS);
        }
    } catch {
        // Storage unavailable: the switch stays as it was
    }
    for (const listener of listeners) { listener(); }
}
