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

/** The game mod, scripted: a device of kind `mod` on its own socket */
export interface FakeGameClient {
    /** Send a message as the mod and wait until the server handled it */
    readonly send: (message: unknown) => Promise<void>;
    /** Everything the server sent the mod */
    readonly messages: () => ServerMessage[];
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

/** The server several pages share */
export class SyncServerMock {
    readonly stub: SyncWorkerStub = createSyncWorkerStub();
    /** The last pairing code a page showed (set by the steps) */
    lastCode = '';
    /** The game mod, once a scenario paired it */
    game: FakeGameClient | undefined;

    /**
     * Route a page's sync requests and socket to this server
     * @param page - A device
     */
    async attach(page: Page): Promise<void> {
        await page.route(SYNC_ROUTE_PATTERN, route => this.#http(route));
        await page.routeWebSocket(SYNC_SOCKET_ROUTE_PATTERN, (socket) => { this.#socket(socket); });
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
        return { send, messages: () => socket.messages() };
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

    #socket(route: WebSocketRoute): void {
        const accountId = new URL(route.url()).searchParams.get('a') ?? '';
        const socket: FakeSocket = this.stub.connect(accountId);
        socket.onSend = (message) => { route.send(message); };
        socket.onClose = (code) => { void route.close({ code }); };
        route.onMessage((message) => { void this.stub.message(accountId, socket, String(message)); });
        route.onClose(() => {
            if (socket.closeCode !== undefined) { return; }
            socket.closeCode = 1000;
            this.stub.account(accountId).object.webSocketClose(socket, 1000);
        });
    }
}
