import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { createSyncWorkerStub, type FakeSocket, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

let stub: SyncWorkerStub;

async function createAccount(name = 'Chrome on Windows'): Promise<{ token: string; deviceId: string; accountId: string }> {
    const response = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name, kind: 'web' }) });
    expect(response.status).toBe(201);
    const body = await response.json() as { token: string; deviceId: string };
    return { ...body, accountId: body.token.split('.', 1)[0] ?? '' };
}

async function connect(accountId: string, token: string, since?: number): Promise<FakeSocket> {
    const socket = stub.connect(accountId);
    await stub.message(accountId, socket, { token, type: 'hello', v: 1, ...(since !== undefined && { since }) });
    return socket;
}

beforeEach(() => {
    stub = createSyncWorkerStub();
});

afterEach(() => {
    vi.useRealTimers();
});

async function pair(token: string, name: string): Promise<{ token: string; deviceId: string }> {
    const made = await stub.fetch('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { code } = await made.json() as { code: string };
    const claimed = await stub.fetch('/pairing/claim', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ code, name, kind: 'mod' }) });
    expect(claimed.status).toBe(201);
    return await claimed.json() as { token: string; deviceId: string };
}

const devicesMessages = (socket: FakeSocket): unknown[] => socket.messages().filter(message => message.type === 'devices');

describe('device list changes', () => {
    test('a device that joins with a code is announced to every connected device', async () => {
        const { token, accountId } = await createAccount();
        const laptop = await connect(accountId, token);
        const otherTab = await connect(accountId, token);
        const silent = stub.connect(accountId);

        const game = await pair(token, 'PVC Trades mod');

        expect(devicesMessages(laptop)).toEqual([{ type: 'devices', joined: game.deviceId }]);
        expect(devicesMessages(otherTab)).toEqual([{ type: 'devices', joined: game.deviceId }]);
        expect(silent.messages()).toEqual([]);
    });

    test('a removed device is announced to the others, never to its own sockets, which are revoked', async () => {
        const { token, accountId } = await createAccount();
        const game = await pair(token, 'PVC Trades mod');
        const laptop = await connect(accountId, token);
        const gameSocket = await connect(accountId, game.token);
        laptop.clear();
        gameSocket.clear();

        const removed = await stub.fetch(`/devices/${game.deviceId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });

        expect(removed.status).toBe(204);
        expect(devicesMessages(laptop)).toEqual([{ type: 'devices', removed: game.deviceId }]);
        expect(gameSocket.messages()).toEqual([{ type: 'revoked' }]);
    });

    test('a refused join or removal announces nothing', async () => {
        const { token, accountId } = await createAccount();
        const laptop = await connect(accountId, token);
        laptop.clear();

        await stub.fetch('/pairing/claim', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ code: 'AAAAAAAA', name: 'x', kind: 'web' }) });
        await stub.fetch('/devices/unknown', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });

        expect(devicesMessages(laptop)).toEqual([]);
    });
});

describe('WebSocket session', () => {
    test('hello is answered with everything and the number of other listening devices', async () => {
        const { token, accountId } = await createAccount();
        const first = await connect(accountId, token);
        expect(first.messages()).toMatchObject([
            { type: 'welcome', rev: 0, full: true, entries: [], watchers: 0 },
            { type: 'watchers', count: 0 },
        ]);

        const second = await connect(accountId, token);
        expect(second.messages()[0]).toMatchObject({ type: 'welcome', watchers: 1 });
        expect(first.messages().at(-1)).toEqual({ type: 'watchers', count: 1 });

        stub.account(accountId).object.webSocketClose(second, 1000);
        expect(first.messages().at(-1)).toEqual({ type: 'watchers', count: 0 });
    });

    test('operations are acknowledged and sent to the other devices', async () => {
        const { token, accountId } = await createAccount();
        const phone = await connect(accountId, token);
        const game = await connect(accountId, token);
        phone.clear();
        game.clear();

        await stub.message(accountId, phone, { type: 'ops', id: 7, ops: [{ c: 'prefs', k: 'player', v: 'Steve' }] });
        expect(phone.messages()).toEqual([{ type: 'ack', id: 7, rev: 1 }]);
        expect(game.messages()).toMatchObject([{ type: 'changes', rev: 1, entries: [{ c: 'prefs', k: 'player', v: 'Steve' }] }]);

        await stub.message(accountId, game, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: null }] });
        expect(phone.messages().at(-1)).toMatchObject({ type: 'changes', rev: 2, entries: [{ c: 'prefs', k: 'player' }] });
    });

    test('a stop the game ticks off leaves every device\'s cart at once', async () => {
        const { token, accountId } = await createAccount();
        const phone = await connect(accountId, token);
        const game = await connect(accountId, token);
        const line = { q: 1, t: { x: 1, y: 64, z: 2, world: 'overworld', result: 'Diamond', resultAmount: 1, costs: [{ name: 'Emerald', amount: 3 }] } };
        await stub.message(accountId, phone, { type: 'ops', id: 1, ops: [{ c: 'cart', k: 'key-1', v: line }] });
        phone.clear();
        game.clear();

        await stub.message(accountId, game, { type: 'ops', id: 2, ops: [{ c: 'progress', k: 'key-1', v: true }] });
        expect(phone.messages()).toMatchObject([{ type: 'changes', rev: 2, entries: [{ c: 'cart', k: 'key-1' }] }]);
        expect(game.messages()).toMatchObject([{ type: 'ack', id: 2, rev: 2 }, { type: 'changes', rev: 2, entries: [{ c: 'cart', k: 'key-1' }, { c: 'progress', k: 'key-1' }] }]);
    });

    test('a device that reconnects gets only what changed since its revision', async () => {
        const { token, accountId } = await createAccount();
        const socket = await connect(accountId, token);
        await stub.message(accountId, socket, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: 'Steve' }] });
        await stub.message(accountId, socket, { type: 'ops', id: 2, ops: [{ c: 'prefs', k: 'flipAlerts', v: true }] });

        const again = await connect(accountId, token, 1);
        expect(again.messages()[0]).toMatchObject({ type: 'welcome', rev: 2, full: false, entries: [{ c: 'prefs', k: 'flipAlerts', v: true }] });
    });

    test('a refused message gets an error with its id and changes nothing', async () => {
        const { token, accountId } = await createAccount();
        const socket = await connect(accountId, token);
        socket.clear();

        await stub.message(accountId, socket, { type: 'ops', id: 3, ops: [{ c: 'cart', k: 'key', v: { q: 1 } }] });
        expect(socket.messages()).toEqual([{ type: 'error', code: 'invalid', id: 3 }]);

        await stub.message(accountId, socket, 'x'.repeat(SYNC_LIMITS.MAX_MESSAGE_BYTES + 1));
        await stub.message(accountId, socket, '{"type":"dance"}');
        expect(socket.messages().slice(1)).toEqual([{ type: 'error', code: 'too-large' }, { type: 'error', code: 'invalid' }]);
        expect(socket.closeCode).toBeUndefined();
    });

    test('closes a socket with a wrong token or without hello first', async () => {
        const { accountId } = await createAccount();
        const wrong = stub.connect(accountId);
        await stub.message(accountId, wrong, { type: 'hello', v: 1, token: `${accountId}.${'y'.repeat(43)}` });
        expect(wrong.messages()).toEqual([{ type: 'error', code: 'unauthorized' }]);
        expect(wrong.closeCode).toBe(4001);

        const other = await createAccount();
        const foreign = stub.connect(accountId);
        await stub.message(accountId, foreign, { type: 'hello', v: 1, token: other.token });
        expect(foreign.closeCode).toBe(4001);

        const silent = stub.connect(accountId);
        await stub.message(accountId, silent, { type: 'ops', id: 1, ops: [{ c: 'prefs', k: 'player', v: 'x' }] });
        expect(silent.messages()).toEqual([{ type: 'error', code: 'hello-first' }]);
        expect(silent.closeCode).toBe(4001);
    });

    test('passes a position on to the other devices at most once a second, and answers pings', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const game = await connect(accountId, token);
        web.clear();
        game.clear();
        const position = { type: 'presence', player: 'Steve', x: 10.5, y: 64, z: -3, world: 'overworld', yaw: 90 };

        await stub.message(accountId, game, position);
        await stub.message(accountId, game, { ...position, x: 11 });
        vi.setSystemTime(Date.now() + SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);
        await stub.message(accountId, game, { ...position, x: 12 });

        expect(web.messages()).toMatchObject([
            { type: 'presence', player: 'Steve', x: 10.5, y: 64, z: -3, world: 'overworld', yaw: 90 },
            { type: 'presence', x: 12 },
        ]);
        expect(game.messages()).toEqual([]);

        await stub.message(accountId, game, { type: 'ping' });
        expect(game.messages()).toEqual([{ type: 'pong' }]);
    });

    test('a fast burst of positions coalesces to the latest and delivers it when the interval elapses', async () => {
        vi.useFakeTimers();
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const game = await connect(accountId, token);
        web.clear();
        const position = { type: 'presence', player: 'Steve', x: 10, y: 64, z: -3, world: 'overworld' };

        await stub.message(accountId, game, position);
        vi.advanceTimersByTime(50);
        await stub.message(accountId, game, { ...position, x: 11 });
        vi.advanceTimersByTime(70);
        await stub.message(accountId, game, { ...position, x: 12 });

        expect(web.messages()).toMatchObject([{ type: 'presence', x: 10 }]);

        vi.advanceTimersByTime(SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS - 120);
        expect(web.messages()).toMatchObject([
            { type: 'presence', x: 10 },
            { type: 'presence', x: 12 },
        ]);

        // The flushed position started a new interval: another immediate update is deferred until the next window
        vi.advanceTimersByTime(50);
        await stub.message(accountId, game, { ...position, x: 13 });
        expect(web.messages()).toHaveLength(2);
        vi.advanceTimersByTime(SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS - 50);
        expect(web.messages()).toMatchObject([
            { type: 'presence', x: 10 },
            { type: 'presence', x: 12 },
            { type: 'presence', x: 13 },
        ]);
    });

    test('gone or socket close cancels a deferred position so it never arrives afterwards', async () => {
        vi.useFakeTimers();
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const game = await connect(accountId, token);
        const position = { type: 'presence', player: 'Steve', x: 10, y: 64, z: -3, world: 'overworld' };

        await stub.message(accountId, game, position);
        web.clear();
        vi.advanceTimersByTime(50);
        await stub.message(accountId, game, { ...position, x: 11 });
        vi.advanceTimersByTime(50);
        await stub.message(accountId, game, { type: 'presence', player: 'Steve', gone: true });
        vi.advanceTimersByTime(SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);

        expect(web.messages().filter(message => message.type === 'presence')).toMatchObject([{ type: 'presence', player: 'Steve', gone: true }]);

        // Same when the socket closes while a position is deferred
        vi.advanceTimersByTime(SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);
        await stub.message(accountId, game, position);
        web.clear();
        vi.advanceTimersByTime(50);
        await stub.message(accountId, game, { ...position, x: 15 });
        stub.account(accountId).object.webSocketClose(game, 1006);
        vi.advanceTimersByTime(SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);

        expect(web.messages().filter(message => message.type === 'presence')).toMatchObject([{ type: 'presence', player: 'Steve', gone: true }]);
    });

    test('when the socket of a device that sent a position closes, the others learn its player is gone, once', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const game = await connect(accountId, token);
        const quiet = await connect(accountId, token);
        await stub.message(accountId, game, { type: 'presence', player: 'Steve', x: 1, y: 64, z: 2, world: 'overworld' });
        web.clear();

        stub.account(accountId).object.webSocketError(game);
        stub.account(accountId).object.webSocketClose(game, 1006);
        stub.account(accountId).object.webSocketClose(quiet, 1000);

        const presences = web.messages().filter(message => message.type === 'presence');
        expect(presences).toMatchObject([{ type: 'presence', player: 'Steve', gone: true, at: Date.now() }]);
    });

    test('a late close of a reconnected device\'s old socket says nothing; the close of its only socket says gone', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { token, accountId } = await createAccount();
        const web = await connect(accountId, token);
        const position = { type: 'presence', player: 'Steve', x: 1, y: 64, z: 2, world: 'overworld' };
        const old = await connect(accountId, token);
        await stub.message(accountId, old, position);
        // The connection dropped; the mod reconnected and reports on its new socket before the old one's close arrives
        vi.setSystemTime(Date.now() + SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS);
        const reconnected = await connect(accountId, token);
        await stub.message(accountId, reconnected, { ...position, x: 2 });
        web.clear();
        const { object } = stub.account(accountId);

        object.webSocketError(old);
        object.webSocketClose(old, 1006);
        expect(web.messages().filter(message => message.type === 'presence')).toEqual([]);

        object.webSocketClose(reconnected, 1006);
        expect(web.messages().filter(message => message.type === 'presence')).toMatchObject([{ type: 'presence', player: 'Steve', gone: true }]);
    });

    test('closes sockets that never said hello when another connects', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { accountId } = await createAccount();
        const silent = stub.connect(accountId);
        vi.setSystemTime(Date.now() + 31_000);
        stub.connect(accountId);
        expect(silent.closeCode).toBe(4008);
    });

    test('a flood of sockets without hello cannot push out a device: the silent ones go first, told to try again', async () => {
        const { token, accountId } = await createAccount();
        const device = await connect(accountId, token);
        const flood = Array.from({ length: 40 }, () => stub.connect(accountId));

        expect(device.closeCode).toBeUndefined();
        expect(flood.filter(socket => socket.closeCode !== undefined).every(socket => socket.closeCode === 4008)).toBe(true);
    });
});
