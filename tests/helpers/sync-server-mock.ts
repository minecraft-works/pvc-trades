/**
 * A fake sync server for browser tests (ADR-045): the real sync Worker and
 * Durable Object code (workers/sync) on the in-memory runtime of
 * sync-worker-stub.ts, reached through `page.route` for HTTP and
 * `page.routeWebSocket` for the socket. Several pages (devices) share one
 * server, and a scripted game mod can join it.
 * @module tests/helpers/sync-server-mock
 */

import type { Page, Route, WebSocketRoute } from '@playwright/test';

import type { ServerMessage } from '../../src/contracts/sync-messages.js';
import { SYNC_ROUTE_PATTERN, SYNC_SOCKET_ROUTE_PATTERN } from './endpoints.js';
import { createSyncWorkerStub, type FakeSocket, type SyncWorkerStub } from './sync-worker-stub.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

/** Where the game mod says its player is (a `presence` message without its type) */
export interface GamePosition {
    readonly player: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly yaw?: number;
    /** How the player travels (`walk`, `elytra`…) */
    readonly travel?: string;
    /** Horizontal blocks a second */
    readonly speed?: number;
    /** The shop place the player looks at */
    readonly look?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string };
}

/** The game mod, scripted: a device of kind `mod` on its own socket */
export interface FakeGameClient {
    /** Send a message as the mod and wait until the server handled it */
    readonly send: (message: unknown) => Promise<void>;
    /**
     * Report the player's position, as the mod does at most four times a
     * second: the server takes each one as if a quarter second had passed
     */
    readonly reportPosition: (position: GamePosition) => Promise<void>;
    /** The mod's connection drops and the server notices (the game closed): the server says the player is gone */
    readonly disconnect: () => void;
    /** Everything the server sent the mod */
    readonly messages: () => ServerMessage[];
}

/** A page's socket to the server: the page's end and the server's */
interface PageSocket {
    readonly route: WebSocketRoute;
    readonly socket: FakeSocket;
}

/**
 * The route the game mod knows: the last `route` entry it was sent
 * @param game - The mod
 * @returns Trade keys in visiting order; empty without a route
 */
export function routeOrder(game: FakeGameClient): string[] {
    const order = routeField(game, 'order');
    return Array.isArray(order) ? order.filter((key): key is string => typeof key === 'string') : [];
}

/**
 * The mode of the route the game mod knows (ADR-050)
 * @param game - The mod
 * @returns `dynamic` or `static`; undefined without a route
 */
export function routeMode(game: FakeGameClient): string | undefined {
    if (routeField(game, 'at') === undefined) { return undefined; }
    const mode = routeField(game, 'mode');
    return typeof mode === 'string' ? mode : 'dynamic';
}

/**
 * A field of the last `route` entry the server sent the mod
 * @param game - The mod
 * @param field - Field of the route's value
 * @returns Its value
 */
function routeField(game: FakeGameClient, field: string): unknown {
    const entries = game.messages().flatMap(message => (message.type === 'welcome' || message.type === 'changes' ? message.entries : []));
    const route = entries.findLast(entry => entry.c === 'route');
    return typeof route?.v === 'object' && route.v !== null ? Reflect.get(route.v, field) : undefined;
}

/**
 * Let the next `presence` on a socket through the server's rate limit (one a
 * quarter second): the scripted mod sends them faster than the real one
 * @param socket - The mod's socket
 */
function forgetLastPresence(socket: FakeSocket): void {
    const attachment: unknown = socket.deserializeAttachment();
    if (typeof attachment !== 'object' || attachment === null) { return; }
    socket.serializeAttachment(Object.fromEntries(Object.entries(attachment).filter(([key]) => key !== 'lastPresence')));
}

/** The server several pages share */
export class SyncServerMock {
    readonly stub: SyncWorkerStub = createSyncWorkerStub();
    /** The last pairing code a page showed (set by the steps) */
    lastCode = '';
    /** The game mod, once a scenario paired it */
    game: FakeGameClient | undefined;
    /** The open sockets of each page */
    readonly #sockets = new Map<Page, PageSocket[]>();
    /** Pages whose network is down: their sockets are refused until it is back */
    readonly #offline = new Set<Page>();
    /** Fields added to every message the server sends a page, as a newer server might */
    readonly #extraFields = new Map<Page, Record<string, unknown>>();

    /**
     * Route a page's sync requests and socket to this server
     * @param page - A device
     */
    async attach(page: Page): Promise<void> {
        await page.route(SYNC_ROUTE_PATTERN, route => this.#http(route));
        await page.routeWebSocket(SYNC_SOCKET_ROUTE_PATTERN, (socket) => { this.#socket(page, socket); });
    }

    /**
     * The page loses its network: its sockets drop and it can't connect until {@link reconnect}
     * @param page - A device
     */
    disconnect(page: Page): void {
        this.#offline.add(page);
        for (const { route, socket } of this.#sockets.get(page) ?? []) {
            // An abnormal close, as when the network goes: the page tries again
            void route.close({ code: 1011 });
            this.#closeServerEnd(new URL(route.url()).searchParams.get('a') ?? '', socket);
        }
        this.#sockets.delete(page);
    }

    /**
     * The page's network is back: its next try connects
     * @param page - A device
     */
    reconnect(page: Page): void {
        this.#offline.delete(page);
    }

    /**
     * Send a page a message as the server, on every socket it has open
     * @param page - A device
     * @param message - Any message, also one the protocol doesn't know
     */
    sendToPage(page: Page, message: unknown): void {
        for (const { route } of this.#sockets.get(page) ?? []) { route.send(JSON.stringify(message)); }
    }

    /**
     * Add fields to every message (and every entry in it) the server sends the page from now on
     * @param page - A device
     * @param fields - Fields the protocol doesn't know
     */
    addUnknownFields(page: Page, fields: Record<string, unknown>): void {
        this.#extraFields.set(page, fields);
    }

    /**
     * Pair a scripted game mod with a code and connect it
     * @param code - Pairing code from a page
     * @returns The mod
     */
    async pairGame(code: string): Promise<FakeGameClient> {
        const response = await this.stub.fetch('/pairing/claim', { method: 'POST', body: JSON.stringify({ code, kind: 'mod', name: 'PVC Trades mod' }) });
        if (response.status !== 201) { throw new Error(`The mod could not pair: ${response.status}`); }
        const { token } = await response.json() as { token: string };
        const accountId = token.split('.', 1)[0] ?? '';
        const socket = this.stub.connect(accountId);
        const send = (message: unknown): Promise<void> => this.stub.message(accountId, socket, message);
        await send({ token, type: 'hello', v: 1 });
        return {
            send,
            reportPosition: (position) => {
                forgetLastPresence(socket);
                return send({ ...position, type: 'presence' });
            },
            disconnect: () => { this.#closeServerEnd(accountId, socket); },
            messages: () => socket.messages(),
        };
    }

    #closeServerEnd(accountId: string, socket: FakeSocket): void {
        if (socket.closeCode !== undefined) { return; }
        this.stub.account(accountId).object.webSocketClose(socket, 1006);
    }

    #toPage(page: Page, message: string): string {
        const fields = this.#extraFields.get(page);
        if (!fields) { return message; }
        const parsed = JSON.parse(message) as Record<string, unknown>;
        const entries = parsed['entries'];
        return JSON.stringify({
            ...parsed,
            ...fields,
            ...(Array.isArray(entries) && { entries: entries.map((entry: unknown) => (typeof entry === 'object' && entry !== null ? { ...entry, ...fields } : entry)) }),
        });
    }

    async #http(route: Route): Promise<void> {
        const request = route.request();
        if (request.method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers: CORS_HEADERS });
            return;
        }
        const url = new URL(request.url());
        const headers: Record<string, string> = {};
        const authorization = await request.headerValue('authorization');
        if (authorization !== null) { headers['Authorization'] = authorization; }
        const body = request.postData();
        // Without an Origin, as the mod's requests: the page's origin varies with the port
        const response = await this.stub.fetch(`${url.pathname}${url.search}`, {
            headers,
            method: request.method(),
            ...(body !== null && { body }),
        });
        await route.fulfill({
            status: response.status,
            headers: { ...CORS_HEADERS, 'Content-Type': response.headers.get('Content-Type') ?? 'application/json' },
            body: response.status === 204 ? '' : await response.text(),
        });
    }

    #socket(page: Page, route: WebSocketRoute): void {
        if (this.#offline.has(page)) {
            void route.close({ code: 1011 });
            return;
        }
        const accountId = new URL(route.url()).searchParams.get('a') ?? '';
        const socket: FakeSocket = this.stub.connect(accountId);
        const open = { route, socket };
        this.#sockets.set(page, [...(this.#sockets.get(page) ?? []), open]);
        const forget = (): void => { this.#sockets.set(page, (this.#sockets.get(page) ?? []).filter(other => other !== open)); };
        socket.onSend = (message) => { route.send(this.#toPage(page, message)); };
        socket.onClose = (code) => {
            forget();
            void route.close({ code });
        };
        route.onMessage((message) => { void this.stub.message(accountId, socket, String(message)); });
        route.onClose(() => {
            forget();
            if (socket.closeCode !== undefined) { return; }
            socket.closeCode = 1000;
            this.stub.account(accountId).object.webSocketClose(socket, 1000);
        });
    }
}
