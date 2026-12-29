/**
 * Device sync on this page (ADR-045): turning it on, joining with a code,
 * leaving, and keeping the stores in step with the account while it is on.
 * The token and the engine's state live in localStorage, so sync resumes on
 * the next visit. Loaded on demand (ADR-021) by app/sync-setup.ts.
 *
 * @module sync/sync-service
 */

import * as v from 'valibot';

import type { App } from '../app/app.js';
import { getHiddenShops, loadHiddenShops } from '../app/hidden-shops-setup.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { type DeviceCredentials, DeviceCredentialsSchema, type SyncDevice } from '../contracts/sync-devices.js';
import { type DevicesChange, knownTravel, type ServerPresence } from '../contracts/sync-messages.js';
import { normalizePairingCode, splitToken } from '../contracts/sync-tokens.js';
import { clearReportedPositions, forgetPosition, reportPosition } from '../map/player-presence.js';
import { showToast } from '../rendering/toast.js';
import { cartStore, favoritesStore, getConfig } from '../stores/index.js';
import { claimPairingCode, createAccount, createPairingCode, deleteAccount, listDevices, removeDevice, SyncApiError } from './sync-api.js';
import { createSyncClient, type SyncClient } from './sync-client.js';
import { createSyncConnection, type SyncConnection, type SyncConnectionStatus } from './sync-connection.js';
import { parseSnapshot, SyncEngine } from './sync-engine.js';
import { createSyncStores, type SyncStores, type UnresolvedCartEntry } from './sync-stores.js';

/** Whether sync is on, and how its connection is doing */
export type SyncState = 'off' | SyncConnectionStatus;

/** What this device holds that joining an account would replace */
export interface LocalCounts {
    readonly cart: number;
    readonly watchlist: number;
    readonly hidden: number;
}

/** Device sync on this page */
export interface SyncService {
    readonly state: () => SyncState;
    /** Listen for changes of the state, the synced data or what is waiting to be sent */
    readonly onChange: (listener: () => void) => () => void;
    /** Listen for the server saying the account's devices changed (ADR-068): a device joined or was removed */
    readonly onDevicesChanged: (listener: (change: DevicesChange) => void) => () => void;
    /** This device's id while sync is on */
    readonly deviceId: () => string | undefined;
    /** Start an account with this device's data */
    readonly turnOn: () => Promise<void>;
    /** Join an account with a code; its data replaces this device's */
    readonly join: (code: string) => Promise<'joined' | 'invalid-code'>;
    /** Stop syncing on this device; its data stays as it is */
    readonly leave: () => void;
    /** Delete the account and everything synced, for every device */
    readonly deleteAccount: () => Promise<void>;
    readonly createPairingCode: () => Promise<{ code: string; expiresAt: number }>;
    readonly devices: () => Promise<{ devices: SyncDevice[]; self: string }>;
    readonly removeDevice: (deviceId: string) => Promise<void>;
    /** Synced cart trades this device can't show (not sold any more) */
    readonly unresolvedCart: () => readonly UnresolvedCartEntry[];
    /** Remove those trades from the synced cart */
    readonly removeUnresolvedCart: () => void;
    /** What joining would replace */
    readonly localCounts: () => LocalCounts;
}

/**
 * A name for this device, e.g. "Firefox on Android"
 * @returns Browser and system, as far as the user agent tells
 */
function describeThisDevice(): string {
    const agent = navigator.userAgent;
    const browsers: readonly [RegExp, string][] = [[/Edg\//u, 'Edge'], [/OPR\//u, 'Opera'], [/Firefox\//u, 'Firefox'], [/Chrome\//u, 'Chrome'], [/Safari\//u, 'Safari']];
    const systems: readonly [RegExp, string][] = [[/Android/u, 'Android'], [/iPhone|iPad/u, 'iOS'], [/Windows/u, 'Windows'], [/Mac OS/u, 'macOS'], [/Linux|CrOS/u, 'Linux']];
    const browser = browsers.find(([pattern]) => pattern.test(agent))?.[1] ?? 'Browser';
    const system = systems.find(([pattern]) => pattern.test(agent))?.[1];
    return system ? `${browser} on ${system}` : browser;
}

function readCredentials(): DeviceCredentials | undefined {
    try {
        const parsed = v.safeParse(DeviceCredentialsSchema, JSON.parse(localStorage.getItem(STORAGE_KEYS.SYNC_DEVICE) ?? 'null'));
        return parsed.success ? parsed.output : undefined;
    } catch {
        return undefined;
    }
}

function readEngine(): SyncEngine {
    try {
        const snapshot = parseSnapshot(JSON.parse(localStorage.getItem(STORAGE_KEYS.SYNC_STATE) ?? 'null'));
        // Without its state the device can't tell its own changes: it takes the account's data
        return snapshot ? new SyncEngine(snapshot) : SyncEngine.start('join');
    } catch {
        return SyncEngine.start('join');
    }
}

function write(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Storage full or unavailable: sync works for this visit
    }
}

function forget(): void {
    try {
        localStorage.removeItem(STORAGE_KEYS.SYNC_DEVICE);
        localStorage.removeItem(STORAGE_KEYS.SYNC_STATE);
    } catch {
        // Storage unavailable
    }
}

/** A running sync: its credentials, engine, client and socket */
interface Active {
    readonly credentials: DeviceCredentials;
    readonly accountId: string;
    readonly engine: SyncEngine;
    readonly client: SyncClient;
    readonly connection: SyncConnection;
}

/**
 * Store a new device's credentials and a fresh engine
 * @param credentials - The device's token and id
 * @param mode - `create`: this device's data starts the account; `join`: the account's data replaces it
 * @returns The engine
 */
function freshEngine(credentials: DeviceCredentials, mode: 'create' | 'join'): SyncEngine {
    write(STORAGE_KEYS.SYNC_DEVICE, credentials);
    const engine = SyncEngine.start(mode);
    write(STORAGE_KEYS.SYNC_STATE, engine.snapshot());
    return engine;
}

/**
 * Tell the user once per page that the server refused changes
 * @returns The client's `onRefused`
 */
function refusalToast(): (code: string) => void {
    let shown = false;
    return (code) => {
        if (shown) { return; }
        shown = true;
        const message = code === 'limit'
            ? 'Some changes were not synced: a cart holds 60 trades, a watchlist or the hidden shops 500'
            : 'Some changes could not be synced';
        showToast({ message, tone: 'alert' });
    };
}

/** What starting sync needs from the service */
interface StartContext {
    readonly app: App;
    readonly syncUrl: () => string;
    readonly stores: () => Promise<SyncStores>;
    /** The running sync, if any (one that was stopped or replaced is no longer it) */
    readonly current: () => Active | undefined;
    /** Make this the running sync */
    readonly activate: (active: Active) => void;
    readonly onStatus: (status: SyncConnectionStatus) => void;
    readonly onChange: () => void;
    readonly onDevices: (change: DevicesChange) => void;
    readonly onRefused: (code: string) => void;
    readonly onRevoked: () => void;
}

/**
 * Show another device's position, as the game mod reports it
 * @param presence - The position
 */
function showPresence(presence: ServerPresence): void {
    if ('gone' in presence) {
        forgetPosition(presence.player);
        return;
    }
    const { player, x, y, z, world, yaw, speed, look } = presence;
    reportPosition({ player, x, y, z, world, yaw, speed, look, travel: knownTravel(presence.travel), at: Date.now() });
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') { globalThis.__reportedPositions = (globalThis.__reportedPositions ?? 0) + 1; }
}

/**
 * Start syncing with a device's credentials: the client over the stores, and its socket
 * @param context - The service's state and callbacks
 * @param credentials - The device's token and id
 * @param engine - Its engine
 */
async function startSync(context: StartContext, credentials: DeviceCredentials, engine: SyncEngine): Promise<void> {
    const parts = splitToken(credentials.token);
    if (!parts) { throw new SyncApiError(0, 'invalid-token'); }
    const ready = await context.stores();
    // The route of the cart as the account holds it: not before this device shows that cart
    const publishRoute = (): void => {
        if (engine.isReconciled('cart')) { context.current()?.client.queue(ready.routeOps(engine.desired('route'))); }
    };
    const client = createSyncClient({
        engine,
        adapters: ready.adapters,
        send: message => context.current()?.connection.send(message) ?? false,
        save: (snapshot) => { write(STORAGE_KEYS.SYNC_STATE, snapshot); },
        onRefused: context.onRefused,
        onPresence: showPresence,
        onDevices: context.onDevices,
        onChange: context.onChange,
        onReceived: (collections) => {
            if (collections.includes('route')) { ready.applyRoute(engine.desired('route')); }
        },
        onWelcome: publishRoute,
    });
    const connection = createSyncConnection({
        baseUrl: context.syncUrl(),
        accountId: parts.accountId,
        token: credentials.token,
        since: () => engine.sinceRevision,
        onMessage: (message) => { client.receive(message); },
        onStatus: context.onStatus,
        onClosed: () => { client.disconnected(); },
        onRevoked: context.onRevoked,
    });
    context.activate({ credentials, engine, client, connection, accountId: parts.accountId });
    // A stored copy of the shop data may be old: carts are matched with the trades sold now
    void context.app.dataLoader.whenFresh().then(() => {
        if (context.current()?.client !== client) { return; }
        ready.setCartReady();
        client.apply('cart');
        client.apply('progress');
        publishRoute();
    });
}

/** Device sync on this page: the running sync, its state and listeners */
class PageSync implements SyncService {
    readonly #app: App;
    readonly #listeners = new Set<() => void>();
    readonly #deviceListeners = new Set<(change: DevicesChange) => void>();
    readonly #context: StartContext;
    #state: SyncState = 'off';
    #active: Active | undefined;
    #stores: SyncStores | undefined;

    /**
     * Create the page's sync service
     * @param app - The app's handlers
     */
    constructor(app: App) {
        this.#app = app;
        this.#context = {
            app,
            syncUrl: () => this.#syncUrl(),
            stores: () => this.#getStores(),
            current: () => this.#active,
            activate: (started) => { this.#active = started; },
            onStatus: (status) => {
                this.#state = status;
                this.#notify();
            },
            onChange: () => { this.#notify(); },
            onDevices: (change) => {
                for (const listener of this.#deviceListeners) { listener(change); }
            },
            onRefused: refusalToast(),
            onRevoked: () => {
                forget();
                this.#stop();
                showToast({ message: 'Sync is off: this device was removed from your synced devices', tone: 'alert' });
            },
        };
    }

    /** Resume sync when this device is paired */
    resume(): void {
        const credentials = readCredentials();
        if (credentials && getConfig().syncUrl !== undefined) {
            this.#start(credentials, readEngine()).catch((error: unknown) => { console.warn('Sync could not start:', error); });
        }
    }

    state(): SyncState {
        return this.#state;
    }

    onChange(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => { this.#listeners.delete(listener); };
    }

    onDevicesChanged(listener: (change: DevicesChange) => void): () => void {
        this.#deviceListeners.add(listener);
        return () => { this.#deviceListeners.delete(listener); };
    }

    deviceId(): string | undefined {
        return this.#active?.credentials.deviceId;
    }

    async turnOn(): Promise<void> {
        const created = await createAccount(this.#syncUrl(), describeThisDevice());
        await this.#start(created, freshEngine(created, 'create'));
    }

    async join(input: string): Promise<'joined' | 'invalid-code'> {
        const code = normalizePairingCode(input);
        if (code === undefined) { return 'invalid-code'; }
        const joined = await claimPairingCode(this.#syncUrl(), code, describeThisDevice()).catch((error: unknown) => {
            if (error instanceof SyncApiError && error.code === 'unknown-code') { return; }
            throw error;
        });
        if (!joined) { return 'invalid-code'; }
        this.#stop();
        await this.#start(joined, freshEngine(joined, 'join'));
        return 'joined';
    }

    leave(): void {
        forget();
        this.#stop();
    }

    async deleteAccount(): Promise<void> {
        await deleteAccount(this.#syncUrl(), this.#token());
        forget();
        this.#stop();
    }

    createPairingCode(): Promise<{ code: string; expiresAt: number }> {
        return createPairingCode(this.#syncUrl(), this.#token());
    }

    devices(): Promise<{ devices: SyncDevice[]; self: string }> {
        return listDevices(this.#syncUrl(), this.#token());
    }

    async removeDevice(deviceId: string): Promise<void> {
        await removeDevice(this.#syncUrl(), this.#token(), deviceId);
        this.#notify();
    }

    unresolvedCart(): readonly UnresolvedCartEntry[] {
        return this.#active && this.#stores ? this.#stores.unresolvedCart(this.#active.engine.desired('cart')) : [];
    }

    removeUnresolvedCart(): void {
        if (!this.#active || !this.#stores) { return; }
        this.#active.client.queue(this.#stores.unresolvedCart(this.#active.engine.desired('cart')).map(({ key }) => ({ c: 'cart', k: key })));
    }

    localCounts(): LocalCounts {
        return { cart: cartStore.uniqueCount, watchlist: favoritesStore.getAll().length, hidden: getHiddenShops()?.getAll().length ?? 0 };
    }

    #notify(): void {
        for (const listener of this.#listeners) { listener(); }
    }

    #syncUrl(): string {
        const url = getConfig().syncUrl;
        if (url === undefined) { throw new SyncApiError(0, 'not-configured'); }
        return url;
    }

    #token(): string {
        if (!this.#active) { throw new SyncApiError(0, 'off'); }
        return this.#active.credentials.token;
    }

    async #getStores(): Promise<SyncStores> {
        if (this.#stores) { return this.#stores; }
        const hiddenShops = await loadHiddenShops();
        const created = createSyncStores({ hiddenShops, app: this.#app, queue: (ops) => { this.#active?.client.queue(ops); } });
        created.listen(() => this.#active?.client, () => {
            const active = this.#active;
            return active?.engine.isReconciled('cart') ? active.engine.desired('route') : undefined;
        });
        this.#stores = created;
        return created;
    }

    async #start(credentials: DeviceCredentials, engine: SyncEngine): Promise<void> {
        await startSync(this.#context, credentials, engine);
        this.#notify();
    }

    #stop(): void {
        this.#active?.connection.stop();
        this.#active = undefined;
        this.#state = 'off';
        clearReportedPositions();
        this.#notify();
    }
}
let service: SyncService | undefined;

/**
 * The page's sync service, created (and resumed) on the first call
 * @param app - The app's handlers
 * @returns Service
 */
export function getSyncService(app: App): SyncService {
    if (!service) {
        const created = new PageSync(app);
        created.resume();
        service = created;
    }
    return service;
}
