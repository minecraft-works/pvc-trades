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
import { STORAGE_KEYS } from '../constants.js';
import { type DeviceCredentials, DeviceCredentialsSchema, type SyncDevice } from '../contracts/sync-devices.js';
import { normalizePairingCode, splitToken } from '../contracts/sync-tokens.js';
import { clearReportedPositions, reportPosition } from '../map/player-presence.js';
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
 * Create the page's sync service, resuming sync when this device is paired
 * @param app - The app's handlers
 * @returns Service
 */
function createSyncService(app: App): SyncService {
    const listeners = new Set<() => void>();
    let state: SyncState = 'off';
    let active: Active | undefined;
    let stores: SyncStores | undefined;
    let refusedShown = false;

    function notify(): void {
        for (const listener of listeners) { listener(); }
    }

    function syncUrl(): string {
        const url = getConfig().syncUrl;
        if (url === undefined) { throw new SyncApiError(0, 'not-configured'); }
        return url;
    }

    async function getStores(): Promise<SyncStores> {
        if (stores) { return stores; }
        const hiddenShops = await loadHiddenShops();
        const created = createSyncStores({ app, hiddenShops, queue: (ops) => { active?.client.queue(ops); } });
        created.listen(() => active?.client, () => (active?.engine.isReconciled('cart') ? active.engine.desired('route') : undefined));
        stores = created;
        return created;
    }

    function stop(): void {
        active?.connection.stop();
        active = undefined;
        state = 'off';
        clearReportedPositions();
        notify();
    }

    function onRefused(code: string): void {
        if (refusedShown) { return; }
        refusedShown = true;
        const message = code === 'limit'
            ? 'Some changes were not synced: a cart holds 60 trades, a watchlist or the hidden shops 500'
            : 'Some changes could not be synced';
        showToast({ message, tone: 'alert' });
    }

    async function start(credentials: DeviceCredentials, engine: SyncEngine): Promise<void> {
        const parts = splitToken(credentials.token);
        if (!parts) { throw new SyncApiError(0, 'invalid-token'); }
        const ready = await getStores();
        // The route of the cart as the account holds it: not before this device shows that cart
        const publishRoute = (): void => {
            if (engine.isReconciled('cart')) { active?.client.queue(ready.routeOps(engine.desired('route'))); }
        };
        const client = createSyncClient({
            engine,
            onRefused,
            adapters: ready.adapters,
            send: message => active?.connection.send(message) ?? false,
            save: (snapshot) => { write(STORAGE_KEYS.SYNC_STATE, snapshot); },
            onPresence: ({ player, x, y, z, world, yaw }) => {
                reportPosition({ player, x, y, z, world, yaw, at: Date.now() });
                if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') { globalThis.__reportedPositions = (globalThis.__reportedPositions ?? 0) + 1; }
            },
            onChange: notify,
            onReceived: (collections) => {
                if (collections.includes('route')) { ready.applyRoute(engine.desired('route')); }
            },
            onWelcome: () => { publishRoute(); },
        });
        const connection = createSyncConnection({
            baseUrl: syncUrl(),
            accountId: parts.accountId,
            token: credentials.token,
            since: () => engine.revision,
            onMessage: (message) => { client.receive(message); },
            onStatus: (status) => {
                state = status;
                notify();
            },
            onClosed: () => { client.disconnected(); },
            onRevoked: () => {
                forget();
                stop();
                showToast({ message: 'Sync is off: this device was removed from your synced devices', tone: 'alert' });
            },
        });
        active = { credentials, engine, client, connection, accountId: parts.accountId };
        // A stored copy of the shop data may be old: carts are matched with the trades sold now
        void app.dataLoader.whenFresh().then(() => {
            if (active?.client !== client) { return; }
            ready.setCartReady();
            client.apply('cart');
            client.apply('progress');
            publishRoute();
        });
        notify();
    }

    function requireActive(): Active {
        if (!active) { throw new SyncApiError(0, 'off'); }
        return active;
    }

    const credentials = readCredentials();
    if (credentials && getConfig().syncUrl !== undefined) {
        start(credentials, readEngine()).catch((error: unknown) => { console.warn('Sync could not start:', error); });
    }

    return {
        state: () => state,
        onChange: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        deviceId: () => active?.credentials.deviceId,
        turnOn: async () => {
            const created = await createAccount(syncUrl(), describeThisDevice());
            write(STORAGE_KEYS.SYNC_DEVICE, created);
            const engine = SyncEngine.start('create');
            write(STORAGE_KEYS.SYNC_STATE, engine.snapshot());
            await start(created, engine);
        },
        join: async (input) => {
            const code = normalizePairingCode(input);
            if (code === undefined) { return 'invalid-code'; }
            try {
                const joined = await claimPairingCode(syncUrl(), code, describeThisDevice());
                stop();
                write(STORAGE_KEYS.SYNC_DEVICE, joined);
                const engine = SyncEngine.start('join');
                write(STORAGE_KEYS.SYNC_STATE, engine.snapshot());
                await start(joined, engine);
                return 'joined';
            } catch (error) {
                if (error instanceof SyncApiError && error.code === 'unknown-code') { return 'invalid-code'; }
                throw error;
            }
        },
        leave: () => {
            forget();
            stop();
        },
        deleteAccount: async () => {
            await deleteAccount(syncUrl(), requireActive().credentials.token);
            forget();
            stop();
        },
        createPairingCode: () => createPairingCode(syncUrl(), requireActive().credentials.token),
        devices: () => listDevices(syncUrl(), requireActive().credentials.token),
        removeDevice: async (deviceId) => {
            await removeDevice(syncUrl(), requireActive().credentials.token, deviceId);
            notify();
        },
        unresolvedCart: () => (active && stores ? stores.unresolvedCart(active.engine.desired('cart')) : []),
        removeUnresolvedCart: () => {
            if (!active || !stores) { return; }
            active.client.queue(stores.unresolvedCart(active.engine.desired('cart')).map(({ key }) => ({ c: 'cart', k: key })));
        },
        localCounts: () => ({
            cart: cartStore.uniqueCount,
            watchlist: favoritesStore.getAll().length,
            hidden: getHiddenShops()?.getAll().length ?? 0,
        }),
    };
}

let service: SyncService | undefined;

/**
 * The page's sync service, created (and resumed) on the first call
 * @param app - The app's handlers
 * @returns Service
 */
export function getSyncService(app: App): SyncService {
    service ??= createSyncService(app);
    return service;
}
