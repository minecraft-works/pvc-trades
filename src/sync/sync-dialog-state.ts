/**
 * What the Sync dialog shows of an account that the server can change under
 * it (ADR-068): the device list, and the pairing code made for another
 * device, which ends when it expires or when a device joins with it. Pure:
 * the dialog (sync-dialog.ts) draws it and reacts to the sync service.
 *
 * @module sync/sync-dialog-state
 */

import { SYNC_LIMITS } from '../contracts/limits.js';
import type { SyncDevice } from '../contracts/sync-devices.js';
import type { DevicesChange } from '../contracts/sync-messages.js';

/** The device list: loading, listed, or couldn't be listed (with Try again) */
export type DeviceList =
    | { readonly status: 'loading' | 'failed' }
    | { readonly status: 'listed'; readonly devices: readonly SyncDevice[]; readonly self: string };

/**
 * Whether a list shows a change the server announced already, so asking for
 * it again would bring nothing new (this device's own removal of a device,
 * shown at once). One loading or failed is never current: it may predate the
 * change
 * @param list - The list shown
 * @param change - The server's `devices`
 * @returns True when the list needs no new request
 */
export function showsChange(list: DeviceList, change: DevicesChange): boolean {
    if (list.status !== 'listed') { return false; }
    const { joined, removed } = change;
    if (joined === undefined && removed === undefined) { return false; }
    const has = (id: string): boolean => list.devices.some(device => device.id === id);
    return (joined === undefined || has(joined)) && (removed === undefined || !has(removed));
}

/**
 * The list without a device this device removed (the server said 204)
 * @param list - The list shown
 * @param deviceId - The removed device
 * @returns The list without it; one not listed is left as it is
 */
export function withoutDevice(list: DeviceList, deviceId: string): DeviceList {
    if (list.status !== 'listed') { return list; }
    return { ...list, devices: list.devices.filter(device => device.id !== deviceId) };
}

/** The pairing code made on this device: none, shown until it expires, expired, or used by a device that joined */
export type Pairing =
    | { readonly status: 'none' }
    | { readonly status: 'expired' }
    | { readonly status: 'shown'; readonly code: string; readonly expiresAt: number }
    | { readonly status: 'used'; readonly deviceId: string };

/** Starts a one-shot timer, and returns what cancels it */
export type Schedule = (callback: () => void, delayMs: number) => () => void;

/** What a {@link PairingCode} needs */
export interface PairingCodeOptions {
    /** The shown code expired (the timer ran out): draw it again */
    readonly onExpired: () => void;
    readonly now?: () => number;
    readonly schedule?: Schedule;
}

const NONE: Pairing = { status: 'none' };

/**
 * A timer on the page's clock (a test's fake one too)
 * @param callback - What runs
 * @param delayMs - When
 * @returns Cancels it
 */
const pageTimer: Schedule = (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    return () => { clearTimeout(timer); };
};

/**
 * The pairing code an account's state holds, with the one timer that ends it:
 * every change goes through here, which cancels the timer of the code it
 * replaces, so no timer outlives its code (or the dialog, which clears it on
 * closing, or the account, which clears it when another takes its place)
 */
export class PairingCode {
    readonly #options: PairingCodeOptions;
    #pairing: Pairing = NONE;
    #cancel: (() => void) | undefined;

    /**
     * No code yet
     * @param options - What to tell when the code expires, the clock and the timer
     */
    constructor(options: PairingCodeOptions) {
        this.#options = options;
    }

    /**
     * What to show
     * @returns The pairing state
     */
    current(): Pairing {
        return this.#pairing;
    }

    /**
     * Show a code the server made. It expires PAIRING_CODE_TTL_MS after the
     * request started, on this device's clock: never after the server's own
     * expiry, whatever this clock says (the server's `expiresAt` is on its own)
     * @param code - The code
     * @param requestedAt - When the request for it started (this device's clock)
     */
    show(code: string, requestedAt: number): void {
        const expiresAt = requestedAt + SYNC_LIMITS.PAIRING_CODE_TTL_MS;
        this.#set({ status: 'shown', code, expiresAt });
        const now = this.#options.now ?? Date.now;
        const schedule = this.#options.schedule ?? pageTimer;
        this.#cancel = schedule(() => {
            this.#cancel = undefined;
            this.#pairing = { status: 'expired' };
            this.#options.onExpired();
        }, Math.max(0, expiresAt - now()));
    }

    /**
     * The server said the account's devices changed. A device that joined
     * used the account's code: an account has one at a time (a newer one ends
     * the one before), so the shown code is used up either way
     * @param change - The server's `devices`
     * @returns Whether the shown code ended
     */
    devicesChanged(change: DevicesChange): boolean {
        if (this.#pairing.status !== 'shown' || change.joined === undefined) { return false; }
        this.#set({ status: 'used', deviceId: change.joined });
        return true;
    }

    /** No code any more (the dialog closed, or the account it was made for isn't this device's) */
    clear(): void {
        this.#set(NONE);
    }

    #set(pairing: Pairing): void {
        this.#cancel?.();
        this.#cancel = undefined;
        this.#pairing = pairing;
    }
}
