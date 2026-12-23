import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { App } from '../app/app.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { SyncApiError } from './sync-api.js';
import type { SyncConnectionOptions, SyncConnectionStatus } from './sync-connection.js';
import type { SyncService } from './sync-service.js';

const ACCOUNT = 'A'.repeat(22);
const CREDENTIALS = { token: `${ACCOUNT}.${'s'.repeat(43)}`, deviceId: 'laptop' };

/** A connection the service made, and its stop */
interface MadeConnection {
    readonly options: SyncConnectionOptions;
    readonly stop: () => void;
}

const mocks = vi.hoisted(() => {
    const config: { syncUrl: string | undefined } = { syncUrl: 'https://pvc-sync.test' };
    const connections: MadeConnection[] = [];
    return { config, connections, createAccount: vi.fn(), claimPairingCode: vi.fn(), createPairingCode: vi.fn(), showToast: vi.fn() };
});

vi.mock('../stores/index.js', () => ({
    cartStore: { uniqueCount: 3 },
    favoritesStore: { getAll: () => [{}, {}] },
    getConfig: () => mocks.config,
}));
vi.mock('../app/hidden-shops-setup.js', () => ({
    getHiddenShops: vi.fn(),
    loadHiddenShops: () => Promise.resolve({}),
}));
vi.mock('../map/player-presence.js', () => ({ clearReportedPositions: vi.fn(), forgetPosition: vi.fn(), reportPosition: vi.fn() }));
vi.mock('../rendering/toast.js', () => ({ showToast: mocks.showToast }));
vi.mock('./sync-stores.js', () => ({
    createSyncStores: () => ({
        adapters: [],
        listen: vi.fn(),
        setCartReady: vi.fn(),
        unresolvedCart: () => [],
        routeOps: () => [],
        applyRoute: vi.fn(),
    }),
}));
vi.mock('./sync-connection.js', () => ({
    createSyncConnection: (options: SyncConnectionOptions) => {
        const connection = { options, stop: vi.fn<() => void>() };
        mocks.connections.push(connection);
        return { send: () => true, stop: connection.stop };
    },
}));
vi.mock('./sync-api.js', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return { ...actual, createAccount: mocks.createAccount, claimPairingCode: mocks.claimPairingCode, createPairingCode: mocks.createPairingCode };
});

const storage = new Map<string, string>();

/** The app as the service uses it: only fresh shop data */
const app = { dataLoader: { whenFresh: () => Promise.resolve() } } as unknown as App;

/**
 * A fresh page: the module's service is created anew
 * @returns The page's sync service
 */
async function openPage(): Promise<SyncService> {
    vi.resetModules();
    const { getSyncService } = await import('./sync-service.js');
    return getSyncService(app);
}

/**
 * The last connection's status callback
 * @param status - Status to report
 */
function connectionSays(status: SyncConnectionStatus): void {
    mocks.connections.at(-1)?.options.onStatus(status);
}

async function apiError(status: number, code: string): Promise<SyncApiError> {
    const { SyncApiError: ErrorClass } = await import('./sync-api.js');
    return new ErrorClass(status, code);
}

beforeEach(() => {
    storage.clear();
    mocks.connections.length = 0;
    mocks.config.syncUrl = 'https://pvc-sync.test';
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe('an unpaired page', () => {
    test('is off, and needs sync on for its device calls', async () => {
        const service = await openPage();

        expect(service.state()).toBe('off');
        expect(service.deviceId()).toBeUndefined();
        expect(() => service.createPairingCode()).toThrow('Sync request failed: 0 off');
        expect(service.localCounts()).toEqual({ cart: 3, watchlist: 2, hidden: 0 });
    });

    test('turning sync on starts an account, keeps its token and connects', async () => {
        mocks.createAccount.mockResolvedValue(CREDENTIALS);
        const service = await openPage();
        const changes = vi.fn();
        service.onChange(changes);

        await service.turnOn();
        connectionSays('online');

        expect(mocks.createAccount).toHaveBeenCalledWith('https://pvc-sync.test', expect.any(String));
        expect(JSON.parse(storage.get(STORAGE_KEYS.SYNC_DEVICE) ?? 'null')).toEqual(CREDENTIALS);
        expect(mocks.connections[0]?.options).toMatchObject({ baseUrl: 'https://pvc-sync.test', accountId: ACCOUNT, token: CREDENTIALS.token });
        expect(service.state()).toBe('online');
        expect(service.deviceId()).toBe('laptop');
        expect(changes).toHaveBeenCalled();
    });

    test('without a sync server in the config, turning on fails', async () => {
        mocks.config.syncUrl = undefined;
        const service = await openPage();

        await expect(service.turnOn()).rejects.toMatchObject({ code: 'not-configured' });
    });
});

describe('joining with a code', () => {
    test('a code that isn\'t one, or one the server doesn\'t know, is invalid', async () => {
        mocks.claimPairingCode.mockRejectedValue(await apiError(404, 'unknown-code'));
        const service = await openPage();

        expect(await service.join('ABC')).toBe('invalid-code');
        expect(mocks.claimPairingCode).not.toHaveBeenCalled();
        expect(await service.join('ABCD-EFGH')).toBe('invalid-code');
        expect(service.state()).toBe('off');
    });

    test('other failures are thrown', async () => {
        mocks.claimPairingCode.mockRejectedValue(await apiError(429, 'rate-limited'));
        const service = await openPage();

        await expect(service.join('ABCD-EFGH')).rejects.toMatchObject({ status: 429 });
    });

    test('a known code joins its account, whose data the engine takes', async () => {
        mocks.claimPairingCode.mockResolvedValue(CREDENTIALS);
        const service = await openPage();

        expect(await service.join('abcd efgh')).toBe('joined');

        expect(mocks.claimPairingCode).toHaveBeenCalledWith('https://pvc-sync.test', 'ABCDEFGH', expect.any(String));
        expect(JSON.parse(storage.get(STORAGE_KEYS.SYNC_STATE) ?? 'null')).toEqual({ known: {}, baseline: {}, pending: [] });
    });
});

describe('a paired page', () => {
    test('resumes sync on the next visit', async () => {
        storage.set(STORAGE_KEYS.SYNC_DEVICE, JSON.stringify(CREDENTIALS));

        const service = await openPage();
        await vi.waitFor(() => { expect(mocks.connections).toHaveLength(1); });

        expect(service.deviceId()).toBe('laptop');
    });

    test('leaving forgets the token and the state, and stops the connection', async () => {
        mocks.createAccount.mockResolvedValue(CREDENTIALS);
        const service = await openPage();
        await service.turnOn();

        service.leave();

        expect(storage.size).toBe(0);
        expect(mocks.connections[0]?.stop).toHaveBeenCalled();
        expect(service.state()).toBe('off');
    });

    test('a device removed elsewhere is told, and sync is off', async () => {
        mocks.createAccount.mockResolvedValue(CREDENTIALS);
        const service = await openPage();
        await service.turnOn();

        mocks.connections[0]?.options.onRevoked();

        expect(service.state()).toBe('off');
        expect(storage.size).toBe(0);
        expect(mocks.showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'alert' }));
    });

    test('device calls use its token', async () => {
        mocks.createAccount.mockResolvedValue(CREDENTIALS);
        mocks.createPairingCode.mockResolvedValue({ code: 'ABCDEFGH', expiresAt: 1 });
        const service = await openPage();
        await service.turnOn();

        expect(await service.createPairingCode()).toEqual({ code: 'ABCDEFGH', expiresAt: 1 });
        expect(mocks.createPairingCode).toHaveBeenCalledWith('https://pvc-sync.test', CREDENTIALS.token);
    });

    test('tells its listeners when the server says the account\'s devices changed, until they stop listening', async () => {
        mocks.createAccount.mockResolvedValue(CREDENTIALS);
        const service = await openPage();
        await service.turnOn();
        const changes = vi.fn();
        const stop = service.onDevicesChanged(changes);

        mocks.connections[0]?.options.onMessage({ type: 'devices', joined: 'game' });
        stop();
        mocks.connections[0]?.options.onMessage({ type: 'devices', removed: 'game' });

        expect(changes.mock.calls).toEqual([[{ type: 'devices', joined: 'game' }]]);
    });
});
