/**
 * The Sync dialog (ADR-045): turn sync on, join with a code from another
 * device, show a code (and link, and game command) for adding one, list and
 * remove the devices, and stop syncing or delete the synced data. Built from
 * the dialog shell (ADR-036); loaded on demand with the rest of sync.
 *
 * @module sync/sync-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants/selectors.js';
import type { SyncDevice } from '../contracts/sync-devices.js';
import type { DevicesChange } from '../contracts/sync-messages.js';
import { formatPairingCode } from '../contracts/sync-tokens.js';
import { openDialog } from '../dialogs/dialog-utilities.js';
import { getElement } from '../rendering/dom.js';
import { replaceContent } from '../rendering/render.js';
import { showToast } from '../rendering/toast.js';
import { SyncApiError } from './sync-api.js';
import { type DeviceList, type Pairing, PairingCode, showsChange, withoutDevice } from './sync-dialog-state.js';
import type { LocalCounts, SyncService } from './sync-service.js';

/** Time the delete button waits for a confirming second click */
const CONFIRM_MS = 4000;

/**
 * What the dialog shows of the account this device syncs with, or of sync
 * being off: a code made for it, its devices, a failed request's words, a
 * delete waiting for its confirming click. Kept for one account only: when
 * the device leaves it, joins another or turns sync on anew, it starts empty
 * (`#account()`), so nothing of an account shows under another
 */
interface AccountState {
    /** This device's id in the account; undefined while sync is off */
    readonly deviceId: string | undefined;
    /** A code this device made for another one, with the timer that ends it (ADR-068) */
    readonly pairing: PairingCode;
    devices: DeviceList;
    confirmDelete: boolean;
    error: string;
}

/** What the dialog shows besides the service's state and the account's */
interface DialogState {
    /** A request is running: the buttons wait */
    busy: boolean;
    /** The code typed (or from a `#pair=` link) */
    codeInput: string;
    /** Joining would replace local data: asking first */
    confirmJoin: LocalCounts | undefined;
}

/**
 * Words for a failed request
 * @param error - What was thrown
 * @returns Message for the user
 */
function describeError(error: unknown): string {
    if (error instanceof SyncApiError && error.status === 0) { return 'Couldn’t reach the sync server. Check your connection and try again.'; }
    // Up to a minute for one address's tries, up to five once everyone together sent too many wrong codes (pairing-store.ts)
    if (error instanceof SyncApiError && error.status === 429) { return 'Too many tries. Wait a few minutes and try again.'; }
    if (error instanceof SyncApiError && error.code === 'limit') { return 'Your account has the most devices it can have (10). Remove one first.'; }
    return 'Something went wrong. Try again.';
}

/**
 * "5 trades, 12 items and 2 hidden shops"
 * @param counts - What this device holds
 * @returns Text, or '' when it holds nothing
 */
function describeCounts(counts: LocalCounts): string {
    const parts = [
        counts.cart > 0 ? `the cart (${counts.cart})` : '',
        counts.watchlist > 0 ? `the watchlist (${counts.watchlist})` : '',
        counts.hidden > 0 ? `the hidden shops (${counts.hidden})` : '',
    ].filter(Boolean);
    if (parts.length <= 1) { return parts.join(''); }
    return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`;
}

/**
 * When a device was last seen, in words
 * @param seen - Time (ms since the epoch)
 * @returns e.g. "today", "3 days ago"
 */
function describeSeen(seen: number): string {
    const days = Math.floor((Date.now() - seen) / 86_400_000);
    if (days <= 0) { return 'today'; }
    return days === 1 ? 'yesterday' : `${days} days ago`;
}

/**
 * An account's state with nothing in it yet
 * @param deviceId - This device's id in the account, undefined while sync is off
 * @param onExpired - Its pairing code expired
 * @returns The state
 */
function emptyAccount(deviceId: string | undefined, onExpired: () => void): AccountState {
    return { deviceId, pairing: new PairingCode({ onExpired }), devices: { status: 'loading' }, confirmDelete: false, error: '' };
}

/** While sync is off no code is made, so none expires */
function ignoreExpiry(): void {
    // Nothing to draw
}

/** The dialog, created on its first opening */
class SyncDialog {
    readonly #service: SyncService;
    readonly #dialog: HTMLDialogElement;
    #state: DialogState = { busy: false, codeInput: '', confirmJoin: undefined };
    #accountState: AccountState = emptyAccount(undefined, ignoreExpiry);
    #confirmTimer: ReturnType<typeof setTimeout> | undefined;
    /** The latest request for the device list: an answer to an earlier one is dropped */
    #deviceLoad = 0;

    constructor(service: SyncService) {
        this.#service = service;
        this.#dialog = getElement<HTMLDialogElement>(DIALOG_IDS.SYNC);
        getElement('close-sync').addEventListener('click', () => { this.#dialog.close(); });
        // A code is shown once: closing ends it, and its timer
        this.#dialog.addEventListener('close', () => { this.#accountState.pairing.clear(); });
        service.onChange(() => {
            if (!this.#dialog.open) { return; }
            // Back online: a list that couldn't be had is asked for again
            if (service.state() === 'online' && this.#account().devices.status === 'failed') { void this.#loadDevices(); }
            this.render();
        });
        service.onDevicesChanged((change) => { this.#devicesChanged(change); });
    }

    /**
     * The state of the account this device syncs with now: a new one, empty,
     * once the device left the account it was kept for, or joined another
     * @returns The state
     */
    #account(): AccountState {
        const deviceId = this.#service.state() === 'off' ? undefined : this.#service.deviceId();
        if (this.#accountState.deviceId !== deviceId) {
            clearTimeout(this.#confirmTimer);
            this.#accountState.pairing.clear();
            this.#accountState = emptyAccount(deviceId, () => { if (this.#dialog.open) { this.render(); } });
        }
        return this.#accountState;
    }

    /**
     * Open the dialog
     * @param code - A code from a `#pair=` link, to join with
     */
    open(code?: string): void {
        this.#state = { busy: false, confirmJoin: undefined, codeInput: code ?? '' };
        // A code is shown once: made again for another device
        const account = this.#account();
        account.pairing.clear();
        account.confirmDelete = false;
        account.error = '';
        openDialog(this.#dialog, () => { this.render(); });
        if (this.#service.state() !== 'off') { void this.#loadDevices(); }
        if (code !== undefined && this.#service.state() === 'off') { this.#askJoin(); }
    }

    render(): void {
        const on = this.#service.state() !== 'off';
        replaceContent(getElement('sync-content'), on ? this.#onBody() : this.#offBody());
        replaceContent(getElement('sync-actions'), on ? this.#onActions() : this.#offActions());
    }

    async #run(task: () => Promise<void>): Promise<void> {
        this.#state.busy = true;
        this.#account().error = '';
        this.render();
        try {
            await task();
        } catch (error) {
            console.warn('Sync request failed:', error);
            this.#account().error = describeError(error);
        } finally {
            this.#state.busy = false;
            this.render();
        }
    }

    /** List the account's devices: "Loading…" until they are in, a failure with Try again */
    async #loadDevices(): Promise<void> {
        const account = this.#account();
        const load = ++this.#deviceLoad;
        account.devices = { status: 'loading' };
        let devices: DeviceList;
        try {
            devices = { status: 'listed', ...(await this.#service.devices()) };
        } catch (error) {
            console.warn('Could not list the synced devices:', error);
            devices = { status: 'failed' };
        }
        // Another account's list by now (left, joined another), or a later request's answer is the one to show
        if (this.#account() !== account || load !== this.#deviceLoad) { return; }
        account.devices = devices;
        if (this.#dialog.open) { this.render(); }
    }

    /**
     * The server said the account's devices changed (ADR-068): a code a
     * device joined with ends, and a list that doesn't show the change yet is
     * asked for again
     * @param change - The server's `devices`
     */
    #devicesChanged(change: DevicesChange): void {
        if (!this.#dialog.open) { return; }
        const account = this.#account();
        account.pairing.devicesChanged(change);
        if (!showsChange(account.devices, change)) { void this.#loadDevices(); }
        this.render();
    }

    #askJoin(): void {
        const counts = this.#service.localCounts();
        if (counts.cart + counts.watchlist + counts.hidden > 0) {
            this.#state.confirmJoin = counts;
            this.render();
            return;
        }
        void this.#join();
    }

    async #join(): Promise<void> {
        this.#state.confirmJoin = undefined;
        await this.#run(async () => {
            const result = await this.#service.join(this.#state.codeInput);
            if (result === 'invalid-code') {
                this.#account().error = 'That code is wrong, used or expired. Make a new one on your other device.';
                return;
            }
            this.#state.codeInput = '';
            showToast({ message: 'Sync is on: this browser now shows your synced data' });
            await this.#loadDevices();
        });
    }

    #offBody(): TemplateResult {
        const { confirmJoin, busy } = this.#state;
        const { error } = this.#account();
        const submit = (event: Event): void => {
            event.preventDefault();
            this.#askJoin();
        };
        const confirmBox = html`
            <div class="sync-confirm" role="alert">
                <p>Joining replaces ${describeCounts(confirmJoin ?? { cart: 0, watchlist: 0, hidden: 0 })} in this browser with the synced ones.</p>
                <button type="button" class="dialog-button" @click=${(): void => { this.#state.confirmJoin = undefined; this.render(); }}>Cancel</button>
                <button id="sync-confirm-join" type="button" class="dialog-button dialog-button--danger" @click=${(): void => { void this.#join(); }}>Replace and join</button>
            </div>
        `;
        return html`
            <p>Keep your cart, route, watchlist and hidden shops the same in every browser you use, and in the game with the PVC Trades mod.</p>
            <p class="dialog-hint">No account or password: devices pair with a code. What syncs is kept on the sync server until you delete it, or a year after its last use.</p>
            <h3 class="dialog-section-title">Already syncing on another device?</h3>
            <form class="sync-join" @submit=${submit}>
                <input id="sync-code-input" class="dialog-input sync-code-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
                    placeholder="Code, e.g. ABCD-EFGH" aria-label="Pairing code from your other device" maxlength="12"
                    .value=${this.#state.codeInput} ?disabled=${busy}
                    @input=${(event: Event): void => { if (event.target instanceof HTMLInputElement) { this.#state.codeInput = event.target.value; } }}>
                <button id="sync-join" type="submit" class="dialog-button" ?disabled=${busy}>Join</button>
            </form>
            ${confirmJoin ? confirmBox : nothing}
            ${error ? html`<p class="sync-error" role="alert">${error}</p>` : nothing}
        `;
    }

    #offActions(): TemplateResult {
        const turnOn = (): void => {
            void this.#run(async () => {
                await this.#service.turnOn();
                showToast({ message: 'Sync is on. Add your other devices with a code.' });
                await this.#loadDevices();
            });
        };
        return html`<button id="sync-turn-on" type="button" class="dialog-button dialog-button--primary" ?disabled=${this.#state.busy} @click=${turnOn}>Turn on sync</button>`;
    }

    #statusLine(): TemplateResult {
        const state = this.#service.state();
        const text = { online: 'Synced', connecting: 'Connecting…', offline: 'Offline: changes are sent when the connection is back', off: '' }[state];
        return html`<p id="sync-status" class="sync-status sync-status--${state}" role="status">${text}</p>`;
    }

    #pairingSection(): TemplateResult {
        const account = this.#account();
        const pairing = account.pairing.current();
        const makeCode = (): void => {
            void this.#run(async () => {
                const requestedAt = Date.now();
                const made = await this.#service.createPairingCode();
                if (this.#account() === account) { account.pairing.show(made.code, requestedAt); }
            });
        };
        if (pairing.status !== 'shown') { return this.#noCodeSection(pairing, makeCode); }
        const code = formatPairingCode(pairing.code);
        const link = `${globalThis.location.origin}${globalThis.location.pathname}#pair=${pairing.code}`;
        const until = new Date(pairing.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const copy = (): void => {
            navigator.clipboard.writeText(link)
                .then(() => { showToast({ message: 'Link copied: open it on your other device' }); })
                .catch(() => { showToast({ message: 'Couldn’t copy the link', tone: 'alert' }); });
        };
        return html`
            <div class="sync-pairing">
                <p class="sync-code" id="sync-code" aria-label="Pairing code">${code}</p>
                <p class="dialog-hint">Enter it in Sync on your other device, or open the link there. In the game: <code>/pvctrades pair ${code}</code>. Works once, until ${until}.</p>
                <button type="button" class="dialog-button" @click=${copy}>Copy link</button>
            </div>
        `;
    }

    /**
     * "Add a device", or what ended the last code (ADR-068): it expired, with
     * New code (no request until pressed), or a device joined with it
     * @param pairing - The code's state
     * @param makeCode - Asks for a code
     * @returns Template
     */
    #noCodeSection(pairing: Exclude<Pairing, { status: 'shown' }>, makeCode: () => void): TemplateResult {
        const { busy } = this.#state;
        if (pairing.status === 'expired') {
            return html`<div class="sync-pairing">
                <p class="dialog-hint" role="status">The code expired. Make a new one to add a device.</p>
                <button id="sync-new-code" type="button" class="dialog-button" ?disabled=${busy} @click=${makeCode}>New code</button>
            </div>`;
        }
        const addButton = html`<button id="sync-add-device" type="button" class="dialog-button" ?disabled=${busy} @click=${makeCode}>Add a device</button>`;
        if (pairing.status === 'none') { return addButton; }
        const { deviceId } = pairing;
        const { devices } = this.#account();
        const name = devices.status === 'listed' ? devices.devices.find(device => device.id === deviceId)?.name : undefined;
        return html`<div class="sync-pairing">
            <p id="sync-device-added" class="dialog-hint" role="status">${name ?? 'A device'} was added with the code.</p>
            ${addButton}
        </div>`;
    }

    #deviceRow(device: SyncDevice, self: string): TemplateResult {
        const remove = (): void => {
            void this.#run(async () => {
                await this.#service.removeDevice(device.id);
                // Shown at once; the server's `devices` that follows finds the list current (ADR-068)
                const account = this.#account();
                account.devices = withoutDevice(account.devices, device.id);
            });
        };
        const isSelf = device.id === self;
        const kind = device.kind === 'mod' ? 'Game mod' : 'Browser';
        const removeButton = html`<button type="button" class="dialog-button sync-remove" aria-label="Remove ${device.name}" ?disabled=${this.#state.busy} @click=${remove}>Remove</button>`;
        return html`
            <li class="dialog-row sync-device">
                <span class="dialog-row-main">
                    <span class="dialog-row-title">${device.name}${isSelf ? html` <span class="sync-self">(this device)</span>` : nothing}</span>
                    <span class="dialog-row-meta">${kind} · last used ${describeSeen(device.seen)}</span>
                </span>
                ${isSelf ? nothing : removeButton}
            </li>
        `;
    }

    #unresolvedSection(): TemplateResult {
        const unresolved = this.#service.unresolvedCart();
        if (unresolved.length === 0) { return html``; }
        const subject = unresolved.length === 1 ? 'A trade in your synced cart isn’t' : `${unresolved.length} trades in your synced cart aren’t`;
        const names = unresolved.map(entry => entry.label).join('; ');
        return html`
            <div class="sync-unresolved">
                <p>${subject} sold any more: ${names}.</p>
                <button type="button" class="dialog-button" @click=${(): void => { this.#service.removeUnresolvedCart(); }}>Remove from the cart</button>
            </div>
        `;
    }

    /**
     * The devices, or where they will be: "Loading…", or a failure with Try again
     * @param devices - The list's state
     * @returns Template
     */
    #deviceList(devices: DeviceList): TemplateResult {
        if (devices.status === 'listed') {
            return html`<ul class="dialog-rows sync-devices">${devices.devices.map(device => this.#deviceRow(device, devices.self))}</ul>`;
        }
        if (devices.status === 'loading') { return html`<p class="dialog-hint">Loading…</p>`; }
        return html`<div class="sync-devices-failed" role="alert">
            <p class="sync-error">Couldn’t list the devices. Check your connection and try again.</p>
            <button id="sync-devices-retry" type="button" class="dialog-button" @click=${(): void => { void this.#loadDevices(); this.render(); }}>Try again</button>
        </div>`;
    }

    #onBody(): TemplateResult {
        const { devices, error } = this.#account();
        return html`
            ${this.#statusLine()}
            <h3 class="dialog-section-title">Add a device</h3>
            ${this.#pairingSection()}
            <h3 class="dialog-section-title">Devices</h3>
            ${this.#deviceList(devices)}
            ${this.#unresolvedSection()}
            ${error ? html`<p class="sync-error" role="alert">${error}</p>` : nothing}
        `;
    }

    #onActions(): TemplateResult {
        const account = this.#account();
        const leave = (): void => {
            this.#service.leave();
            showToast({ message: 'Sync is off in this browser. Your data here stays as it is.' });
        };
        const remove = (): void => {
            if (!account.confirmDelete) {
                account.confirmDelete = true;
                clearTimeout(this.#confirmTimer);
                this.#confirmTimer = setTimeout(() => { account.confirmDelete = false; this.render(); }, CONFIRM_MS);
                this.render();
                return;
            }
            clearTimeout(this.#confirmTimer);
            account.confirmDelete = false;
            void this.#run(async () => {
                await this.#service.deleteAccount();
                showToast({ message: 'Synced data deleted. Every device stopped syncing.' });
            });
        };
        return html`
            <button id="sync-leave" type="button" class="dialog-button" ?disabled=${this.#state.busy} @click=${leave}>Stop syncing here</button>
            <button id="sync-delete" type="button" class="dialog-button dialog-button--danger ${account.confirmDelete ? 'confirming' : ''}" ?disabled=${this.#state.busy} @click=${remove}>
                ${account.confirmDelete ? 'Delete for every device?' : 'Delete synced data'}
            </button>
        `;
    }
}

let dialog: SyncDialog | undefined;

/**
 * Open the Sync dialog
 * @param service - The page's sync service
 * @param code - A pairing code from a `#pair=` link
 */
export function openSyncDialog(service: SyncService, code?: string): void {
    dialog ??= new SyncDialog(service);
    dialog.open(code);
}
