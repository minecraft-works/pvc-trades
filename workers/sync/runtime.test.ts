import { afterEach, describe, expect, test, vi } from 'vitest';

import { createWebSocketPair, type DurableObjectState, type HibernatingSocket, setAutoResponse } from './runtime.js';

const unused = (): never => { throw new Error('not used'); };

/**
 * A socket the runtime would make
 * @returns The socket
 */
const socket = (): HibernatingSocket => ({ send: unused, close: unused, serializeAttachment: unused, deserializeAttachment: unused });

const state = (extra: Record<string, unknown> = {}): DurableObjectState => ({
    storage: { sql: { exec: unused }, transactionSync: unused, setAlarm: unused, deleteAlarm: unused, deleteAll: unused },
    acceptWebSocket: unused,
    getWebSockets: () => [],
    ...extra,
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('WebSocket pairs', () => {
    test('exist only in Workers', () => {
        expect(createWebSocketPair()).toBeUndefined();
    });

    test('are the client end and the server end of the runtime\'s pair', () => {
        const server = socket();
        vi.stubGlobal('WebSocketPair', function WebSocketPair(this: Record<number, unknown>) {
            this[0] = 'client';
            this[1] = server;
        });

        expect(createWebSocketPair()).toEqual({ client: 'client', server });
    });

    test('a server end without a socket\'s methods is no pair', () => {
        vi.stubGlobal('WebSocketPair', function WebSocketPair(this: Record<number, unknown>) {
            this[0] = 'client';
            this[1] = {};
        });

        expect(createWebSocketPair()).toBeUndefined();
    });
});

describe('automatic answers to pings', () => {
    test('are set when the runtime offers them, and skipped when it doesn\'t', () => {
        const setWebSocketAutoResponse = vi.fn();
        vi.stubGlobal('WebSocketRequestResponsePair', function WebSocketRequestResponsePair(this: Record<string, unknown>, request: string, response: string) {
            this['request'] = request;
            this['response'] = response;
        });

        setAutoResponse(state({ setWebSocketAutoResponse }), 'ping', 'pong');
        setAutoResponse(state(), 'ping', 'pong');

        expect(setWebSocketAutoResponse).toHaveBeenCalledOnce();
        expect(setWebSocketAutoResponse.mock.calls[0]?.[0]).toMatchObject({ request: 'ping', response: 'pong' });
    });
});
