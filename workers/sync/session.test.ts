import { DatabaseSync } from 'node:sqlite';

import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { AccountStore } from './account-store.js';
import type { SqlValue } from './runtime.js';
import { CLOSE_CODES, handleMessage, type SessionContext, type SocketState } from './session.js';

const ACCOUNT = 'A'.repeat(22);
const SECRET = 's'.repeat(43);
const TOKEN = `${ACCOUNT}.${SECRET}`;

/**
 * An account with one device whose secret is {@link SECRET}
 * @returns Its store
 */
function account(): AccountStore {
    const database = new DatabaseSync(':memory:');
    const store = new AccountStore({
        sql: {
            exec: (query, ...bindings) => {
                const rows = database.prepare(query).all(...bindings) as Record<string, SqlValue>[];
                return { toArray: () => rows };
            },
        },
        transaction: work => work(),
        now: () => 1000,
    });
    store.init(ACCOUNT);
    store.addDevice({ id: 'phone', hash: `hash:${SECRET}`, name: 'Phone', kind: 'web' });
    return store;
}

function context(store: AccountStore, state: SocketState = {}, now = 1000): SessionContext {
    return { store, state, now, hash: secret => Promise.resolve(`hash:${secret}`), watchers: () => 2 };
}

describe('hello', () => {
    test('authenticates the socket and answers with what it hasn\'t seen', async () => {
        const result = await handleMessage(context(account()), JSON.stringify({ type: 'hello', v: 1, token: TOKEN }));

        expect(result).toEqual({
            reply: [{ type: 'welcome', deviceId: 'phone', rev: 0, full: true, entries: [], applied: [], watchers: 2 }],
            others: [],
            state: { deviceId: 'phone' },
            joined: true,
        });
    });

    test('a wrong token closes the socket; a second hello is invalid', async () => {
        const store = account();

        const wrong = await handleMessage(context(store), JSON.stringify({ type: 'hello', v: 1, token: `${ACCOUNT}.${'x'.repeat(43)}` }));
        expect(wrong).toMatchObject({ reply: [{ type: 'error', code: 'unauthorized' }], close: CLOSE_CODES.UNAUTHORIZED });

        const again = await handleMessage(context(store, { deviceId: 'phone' }), JSON.stringify({ type: 'hello', v: 1, token: TOKEN }));
        expect(again).toEqual({ reply: [{ type: 'error', code: 'invalid' }], others: [], state: { deviceId: 'phone' } });
    });

    test('anything before hello closes the socket', async () => {
        const result = await handleMessage(context(account()), '{"type":"ping"}');

        expect(result).toMatchObject({ reply: [{ type: 'error', code: 'hello-first' }], close: CLOSE_CODES.UNAUTHORIZED });
    });
});

describe('an authenticated socket', () => {
    const state = { deviceId: 'phone' };

    test('ops are acknowledged to it and sent to the others as changes', async () => {
        const result = await handleMessage(context(account(), state), JSON.stringify({ type: 'ops', id: 5, ops: [{ c: 'watchlist', k: 'elytra', v: { addedAt: 1 } }] }));

        expect(result).toEqual({
            reply: [{ type: 'ack', id: 5, rev: 1 }],
            others: [{ type: 'changes', rev: 1, by: 'phone', entries: [{ c: 'watchlist', k: 'elytra', v: { addedAt: 1 } }] }],
            state,
        });
    });

    test('a stop it ticks off leaves the cart: after its ack it is told what the server made of the tick', async () => {
        const result = await handleMessage(context(account(), state), JSON.stringify({ type: 'ops', id: 6, ops: [{ c: 'progress', k: 'a', v: true }] }));

        expect(result.reply).toEqual([
            { type: 'ack', id: 6, rev: 0 },
            { type: 'changes', rev: 0, by: 'phone', entries: [{ c: 'cart', k: 'a' }, { c: 'progress', k: 'a' }] },
        ]);
    });

    test('refused ops get an error with their id; ops that change nothing send no changes', async () => {
        const store = account();

        const refused = await handleMessage(context(store, state), JSON.stringify({ type: 'ops', id: 1, ops: [{ c: 'cart', k: 'a', v: { q: 1 } }] }));
        expect(refused.reply).toEqual([{ type: 'error', code: 'invalid', id: 1 }]);
        const unchanged = await handleMessage(context(store, state), JSON.stringify({ type: 'ops', id: 2, ops: [{ c: 'progress', k: 'a' }] }));
        expect(unchanged.others).toEqual([]);
    });

    test('a position goes to the others at most every PRESENCE_MIN_INTERVAL_MS; a faster one is deferred', async () => {
        const store = account();
        const presence = JSON.stringify({ type: 'presence', player: 'Steve', x: 1, y: 2, z: 3, world: 'overworld' });
        const later = JSON.stringify({ type: 'presence', player: 'Steve', x: 9, y: 2, z: 3, world: 'overworld' });

        const first = await handleMessage(context(store, state, 1000), presence);
        expect(first).toEqual({ reply: [], others: [{ type: 'presence', deviceId: 'phone', player: 'Steve', x: 1, y: 2, z: 3, world: 'overworld', at: 1000 }], state: { ...state, lastPresence: 1000, presencePlayer: 'Steve' } });
        const soon = await handleMessage(context(store, first.state, 1000 + SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS - 1), later);
        expect(soon.others).toEqual([]);
        expect(soon.state).toEqual(first.state);
        expect(soon.deferredPresence).toEqual({
            message: { type: 'presence', deviceId: 'phone', player: 'Steve', x: 9, y: 2, z: 3, world: 'overworld', at: 1000 + SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS - 1 },
            delayMs: 1,
        });
    });

    test('a position passes on how the player travels, their speed to one decimal and the shop they look at', async () => {
        const look = { x: 100, y: 64, z: 200, world: 'overworld' };
        const presence = JSON.stringify({ type: 'presence', player: 'Steve', x: 1, y: 2, z: 3, world: 'overworld', travel: 'elytra', speed: 29.54, look });

        const result = await handleMessage(context(account(), state, 1000), presence);

        expect(result.others).toEqual([{ type: 'presence', deviceId: 'phone', player: 'Steve', x: 1, y: 2, z: 3, world: 'overworld', travel: 'elytra', speed: 29.5, at: 1000, look }]);
        expect(result.state).toEqual({ ...state, lastPresence: 1000, presencePlayer: 'Steve' });
    });

    test('gone after a position passes at once, even within the interval, and only once', async () => {
        const store = account();
        const gone = JSON.stringify({ type: 'presence', player: 'Steve', gone: true });
        const position = await handleMessage(context(store, state, 1000), JSON.stringify({ type: 'presence', player: 'Steve', x: 1, y: 2, z: 3, world: 'overworld' }));

        const first = await handleMessage(context(store, position.state, 1001), gone);
        expect(first.others).toEqual([{ type: 'presence', deviceId: 'phone', player: 'Steve', gone: true, at: 1001 }]);
        expect(first.state).toEqual({ ...state, lastPresence: 1001 });
        const again = await handleMessage(context(store, first.state, 1002), gone);
        expect(again.others).toEqual([]);
    });

    test('a ping gets a pong; too large or invalid text an error, and the socket stays open', async () => {
        const store = account();

        const pong = await handleMessage(context(store, state), '{"type":"ping"}');
        expect(pong.reply).toEqual([{ type: 'pong' }]);
        const large = await handleMessage(context(store, state), 'x'.repeat(SYNC_LIMITS.MAX_MESSAGE_BYTES + 1));
        expect(large.reply).toEqual([{ type: 'error', code: 'too-large' }]);
        const invalid = await handleMessage(context(store, state), 'not json');
        expect(invalid.reply).toEqual([{ type: 'error', code: 'invalid' }]);
        expect(invalid.close).toBeUndefined();
    });
});
