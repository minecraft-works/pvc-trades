/**
 * An in-memory Cloudflare runtime for the sync Worker (workers/sync): Durable
 * Objects with Node's SQLite, hibernating sockets that record what they are
 * sent, a rate limiter and a settable clock. Worker unit tests and the E2E
 * fake sync server (sync-server-mock.ts) run the real Worker code on it.
 * @module tests/helpers/sync-worker-stub
 */

import { DatabaseSync } from 'node:sqlite';

import type { ServerMessage } from '../../src/contracts/sync-messages.js';
import worker, { type Env as SyncEnvironment, PairingDirectory, ShopReports, SyncAccount } from '../../workers/sync/index.js';
import type { DurableObjectState, HibernatingSocket, SqlStorage, SqlValue } from '../../workers/sync/runtime.js';
import { createD1Stub, type D1Stub } from './d1-stub.js';

/** A server-side socket that records what it is sent */
export class FakeSocket implements HibernatingSocket {
    readonly sent: string[] = [];
    closeCode: number | undefined;
    #attachment: unknown;
    /** Called with every message sent to it (the E2E server forwards them to the page) */
    onSend: ((message: string) => void) | undefined;
    /** Called when the server closes it */
    onClose: ((code: number) => void) | undefined;

    send = (message: string): void => {
        if (this.closeCode !== undefined) { throw new Error('Socket closed'); }
        this.sent.push(message);
        this.onSend?.(message);
    };

    close = (code = 1000): void => {
        if (this.closeCode !== undefined) { return; }
        this.closeCode = code;
        this.onClose?.(code);
    };

    serializeAttachment = (value: unknown): void => { this.#attachment = structuredClone(value); };

    deserializeAttachment = (): unknown => this.#attachment;

    /**
     * The messages sent so far, parsed
     * @returns Messages
     */
    messages(): ServerMessage[] {
        return this.sent.map(text => JSON.parse(text) as ServerMessage);
    }

    /** Forget the messages sent so far */
    clear(): void {
        this.sent.length = 0;
    }
}

/**
 * Rows of node:sqlite as the Durable Object SQL API returns them
 * @param rows - Rows
 * @returns Rows with numbers for bigints
 */
function toSqlRows(rows: readonly Record<string, unknown>[]): Record<string, SqlValue>[] {
    return rows.map((row) => {
        const result: Record<string, SqlValue> = {};
        for (const [key, value] of Object.entries(row)) {
            result[key] = typeof value === 'bigint' ? Number(value) : (value as SqlValue);
        }
        return result;
    });
}

/** A Durable Object's state over an in-memory SQLite database */
class FakeState implements DurableObjectState {
    readonly #database = new DatabaseSync(':memory:');
    readonly #sockets: FakeSocket[] = [];
    alarm: number | undefined;

    readonly storage = {
        sql: {
            // Like Cloudflare's, exec runs the statement at once; toArray only reads the rows
            exec: (query: string, ...bindings: readonly (string | number)[]) => {
                const rows = toSqlRows(this.#database.prepare(query).all(...bindings));
                return { toArray: () => rows };
            },
        } satisfies SqlStorage,
        transactionSync: <T>(work: () => T): T => {
            this.#database.exec('BEGIN');
            try {
                const result = work();
                this.#database.exec('COMMIT');
                return result;
            } catch (error) {
                this.#database.exec('ROLLBACK');
                throw error;
            }
        },
        setAlarm: (time: number): Promise<void> => {
            this.alarm = time;
            return Promise.resolve();
        },
        deleteAlarm: (): Promise<void> => {
            this.alarm = undefined;
            return Promise.resolve();
        },
        deleteAll: (): Promise<void> => {
            const tables = this.#database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
            for (const { name } of tables) { this.#database.exec(`DROP TABLE IF EXISTS "${String(name)}"`); }
            return Promise.resolve();
        },
    };

    acceptWebSocket = (socket: HibernatingSocket): void => {
        if (socket instanceof FakeSocket) { this.#sockets.push(socket); }
    };

    getWebSockets = (): HibernatingSocket[] => this.#sockets.filter(socket => socket.closeCode === undefined);

    /**
     * Rows of a query (assertions)
     * @param query - SQL
     * @returns Rows
     */
    rows(query: string): Record<string, unknown>[] {
        return this.#database.prepare(query).all();
    }
}

/** A sync Worker with its Durable Objects in memory */
export interface SyncWorkerStub {
    readonly env: SyncEnvironment;
    /** The admin shops' KV namespace (the shops the game mod reported), in memory */
    readonly kv: Map<string, string>;
    /** The history database (the map art pictures the game mod reported), in memory */
    readonly historyDatabase: D1Stub;
    /** Send a request to the Worker */
    readonly fetch: (path: string, init?: RequestInit) => Promise<Response>;
    /** The object of an account (created on first use) */
    readonly account: (accountId: string) => { readonly object: SyncAccount; readonly state: FakeState };
    /** Open a WebSocket to an account's object (the Worker's `/ws` needs Cloudflare's WebSocketPair) */
    readonly connect: (accountId: string) => FakeSocket;
    /** Send a message on a socket and wait until the object handled it */
    readonly message: (accountId: string, socket: FakeSocket, message: unknown) => Promise<void>;
    /** Make the rate limiter refuse (`'limit'`) or throw (`'fail'`) */
    rateLimit: 'allow' | 'limit' | 'fail';
    /** The shop reports' object and its state (created on first use) */
    readonly shopReports: () => { readonly object: ShopReports; readonly state: FakeState };
    /** The pairing directory's object and its state (created on first use) */
    readonly pairing: () => { readonly object: PairingDirectory; readonly state: FakeState };
}

/** Origin the stub's Worker allows */
export const SYNC_TEST_ORIGIN = 'http://localhost:5173';

/**
 * Create the Worker and its objects in memory
 * @returns The stub
 */
export function createSyncWorkerStub(): SyncWorkerStub {
    const accounts = new Map<string, { object: SyncAccount; state: FakeState }>();
    const kv = new Map<string, string>();
    const historyDatabase = createD1Stub(new URL('../../workers/history/migrations/', import.meta.url));
    let directory: { object: PairingDirectory; state: FakeState } | undefined;
    let reports: { object: ShopReports; state: FakeState } | undefined;
    const limiter = {
        limit: () => (stub.rateLimit === 'fail' ? Promise.reject(new Error('limiter down')) : Promise.resolve({ success: stub.rateLimit === 'allow' })),
    };

    const stub: SyncWorkerStub = {
        kv,
        historyDatabase,
        rateLimit: 'allow',
        env: {
            ALLOWED_ORIGINS: SYNC_TEST_ORIGIN,
            ADMIN_SHOPS_KV: {
                get: key => Promise.resolve(kv.get(key)),
                put: (key, value) => {
                    kv.set(key, value);
                    return Promise.resolve();
                },
            },
            HISTORY_DB: historyDatabase,
            RATE_LIMITER: limiter,
            MAP_ART_LIMITER: limiter,
            SYNC_ACCOUNT: {
                idFromName: name => name,
                get: id => ({ fetch: request => stub.account(String(id)).object.fetch(request) }),
            },
            PAIRING: {
                idFromName: name => name,
                get: () => ({
                    fetch: request => stub.pairing().object.fetch(request),
                }),
            },
            SHOP_REPORTS: {
                idFromName: name => name,
                get: () => ({ fetch: request => stub.shopReports().object.fetch(request) }),
            },
        },
        pairing: () => {
            if (!directory) {
                const state = new FakeState();
                directory = { object: new PairingDirectory(state, undefined), state };
            }
            return directory;
        },
        shopReports: () => {
            if (!reports) {
                const state = new FakeState();
                reports = { object: new ShopReports(state, stub.env), state };
            }
            return reports;
        },
        fetch: (path, init) => worker.fetch(new Request(`https://pvc-sync.test${path}`, init), stub.env),
        account: (accountId) => {
            let entry = accounts.get(accountId);
            if (!entry) {
                const state = new FakeState();
                entry = { object: new SyncAccount(state, undefined), state };
                accounts.set(accountId, entry);
            }
            return entry;
        },
        connect: (accountId) => {
            const socket = new FakeSocket();
            stub.account(accountId).object.acceptSocket(socket);
            return socket;
        },
        message: (accountId, socket, message) => stub.account(accountId).object.webSocketMessage(socket, typeof message === 'string' ? message : JSON.stringify(message)),
    };
    return stub;
}
