import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type FakeSocket, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import type { ClientMessage, ServerMessage } from '../contracts/sync-messages.js';
import type { SyncCollection } from '../contracts/sync-values.js';
import { createSyncClient, type SyncAdapter, type SyncClient } from './sync-client.js';
import { SyncEngine } from './sync-engine.js';
import type { EntryMap } from './sync-entries.js';

/** A store of one collection in memory; `hidden` keys exist but the device can't show them */
class FakeStore {
    entries = new Map<string, unknown>();
    readable = true;
    hidden = new Set<string>();
    writes = 0;
    onChange: () => void = () => { /* set by the device */ };

    set(key: string, value: unknown): void {
        this.entries.set(key, value);
        this.onChange();
    }

    delete(key: string): void {
        this.entries.delete(key);
        this.onChange();
    }

    adapter(collection: SyncCollection): SyncAdapter {
        return {
            collection,
            read: () => (this.readable ? new Map([...this.entries].filter(([key]) => !this.hidden.has(key))) : undefined),
            write: (entries: EntryMap) => {
                this.writes += 1;
                this.entries = new Map([...entries].filter(([key]) => !this.hidden.has(key)));
                this.onChange();
            },
        };
    }
}

interface Device {
    readonly client: SyncClient;
    readonly engine: SyncEngine;
    readonly watchlist: FakeStore;
    readonly cart: FakeStore;
    readonly sent: unknown[];
    socket: FakeSocket | undefined;
    refused: string[];
}

let stub: SyncWorkerStub;
let accountId: string;
const work: Promise<void>[] = [];

/** Wait until the server handled every message sent so far, and the answers were handled */
async function settle(): Promise<void> {
    while (work.length > 0) { await Promise.all(work.splice(0)); }
}

function createDevice(engine: SyncEngine): Device {
    const watchlist = new FakeStore();
    const cart = new FakeStore();
    const device: Device = {
        engine,
        watchlist,
        cart,
        sent: [],
        socket: undefined,
        refused: [],
        client: createSyncClient({
            engine,
            adapters: [watchlist.adapter('watchlist'), cart.adapter('cart')],
            send: (message) => {
                if (!device.socket || device.socket.closeCode !== undefined) { return false; }
                device.sent.push(message);
                work.push(stub.message(accountId, device.socket, message));
                return true;
            },
            save: () => { /* kept in the engine */ },
            onRefused: (code) => { device.refused.push(code); },
        }),
    };
    watchlist.onChange = () => { device.client.localChanged('watchlist'); };
    cart.onChange = () => { device.client.localChanged('cart'); };
    return device;
}

async function connect(device: Device, token: string): Promise<void> {
    const socket = stub.connect(accountId);
    socket.onSend = (text) => { device.client.receive(JSON.parse(text) as ServerMessage); };
    device.socket = socket;
    const since = device.engine.revision;
    await stub.message(accountId, socket, { token, type: 'hello', v: 1, ...(since !== undefined && { since }) });
    await settle();
}

function disconnect(device: Device): void {
    device.socket?.close(1000);
    device.socket = undefined;
    device.client.disconnected();
}

async function createAccount(): Promise<{ first: string; second: string }> {
    const created = await stub.fetch('/accounts', { method: 'POST', body: JSON.stringify({ name: 'Laptop', kind: 'web' }) });
    const { token } = await created.json() as { token: string };
    accountId = token.split('.', 1)[0] ?? '';
    const code = await stub.fetch('/pairing', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { code: pairing } = await code.json() as { code: string };
    const claimed = await stub.fetch('/pairing/claim', { method: 'POST', body: JSON.stringify({ code: pairing, name: 'Phone', kind: 'web' }) });
    const { token: second } = await claimed.json() as { token: string };
    return { first: token, second };
}

let tokens: { first: string; second: string };

beforeEach(async () => {
    stub = createSyncWorkerStub();
    tokens = await createAccount();
});

describe('sync client', () => {
    test('the first device uploads its data; a joining device shows the account data instead of its own', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        laptop.watchlist.entries.set('elytra', { addedAt: 1 });
        await connect(laptop, tokens.first);

        const phone = createDevice(SyncEngine.start('join'));
        phone.watchlist.entries.set('dirt', { addedAt: 2 });
        await connect(phone, tokens.second);

        expect([...phone.watchlist.entries]).toEqual([['elytra', { addedAt: 1 }]]);
        expect(phone.sent).toEqual([]);
    });

    test('a change on one device shows on the other, and showing it sends nothing back', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        const phone = createDevice(SyncEngine.start('join'));
        await connect(laptop, tokens.first);
        await connect(phone, tokens.second);

        laptop.watchlist.set('elytra', { addedAt: 1, alert: false });
        await settle();
        expect(phone.watchlist.entries.get('elytra')).toEqual({ addedAt: 1, alert: false });

        laptop.watchlist.delete('elytra');
        await settle();
        expect(phone.watchlist.entries.size).toBe(0);
        expect(phone.sent).toEqual([]);
    });

    test('changes made offline are sent after reconnecting, and changes missed meanwhile arrive', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        const phone = createDevice(SyncEngine.start('join'));
        await connect(laptop, tokens.first);
        await connect(phone, tokens.second);

        disconnect(phone);
        phone.watchlist.set('beacon', { addedAt: 3 });
        laptop.watchlist.set('elytra', { addedAt: 4 });
        await settle();

        await connect(phone, tokens.second);
        expect([...phone.watchlist.entries.keys()].toSorted((a, b) => a.localeCompare(b))).toEqual(['beacon', 'elytra']);
        expect([...laptop.watchlist.entries.keys()].toSorted((a, b) => a.localeCompare(b))).toEqual(['beacon', 'elytra']);
        expect(phone.sent.at(-1)).toMatchObject({ type: 'ops', ops: [{ c: 'watchlist', k: 'beacon' }] });
    });

    test('a change applied before its acknowledgement was lost is not sent again over a later change', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        const phone = createDevice(SyncEngine.start('join'));
        await connect(laptop, tokens.first);
        await connect(phone, tokens.second);

        const laptopSocket = laptop.socket;
        if (laptopSocket) { laptopSocket.onSend = () => { /* the connection drops: the ack never arrives */ }; }
        laptop.watchlist.set('elytra', { addedAt: 1, alert: true });
        await settle();
        disconnect(laptop);
        phone.watchlist.set('elytra', { addedAt: 1, alert: false });
        await settle();

        await connect(laptop, tokens.first);
        expect(laptop.engine.pending()).toEqual([]);
        expect(laptop.watchlist.entries.get('elytra')).toEqual({ addedAt: 1, alert: false });
        expect(phone.watchlist.entries.get('elytra')).toEqual({ addedAt: 1, alert: false });
    });

    test('when two devices change the same entry, the last to reach the server wins on both', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        const phone = createDevice(SyncEngine.start('join'));
        await connect(laptop, tokens.first);
        await connect(phone, tokens.second);

        disconnect(phone);
        laptop.watchlist.set('elytra', { addedAt: 1, alert: true });
        phone.watchlist.set('elytra', { addedAt: 1, alert: false });
        await settle();
        await connect(phone, tokens.second);

        expect(laptop.watchlist.entries.get('elytra')).toEqual({ addedAt: 1, alert: false });
        expect(phone.watchlist.entries.get('elytra')).toEqual({ addedAt: 1, alert: false });
    });

    test('a store that cannot be read yet is synced once it can, keeping what the user changed meanwhile', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        laptop.cart.entries.set('k1', { q: 1, t: snapshot('Diamond') });
        await connect(laptop, tokens.first);

        const restarted = createDevice(new SyncEngine(laptop.engine.snapshot()));
        restarted.cart.entries = new Map(laptop.cart.entries);
        restarted.cart.readable = false;
        await connect(restarted, tokens.first);
        restarted.cart.entries.set('k2', { q: 2, t: snapshot('Elytra') });
        restarted.cart.onChange();
        await settle();
        expect(restarted.sent).toEqual([]);

        restarted.cart.readable = true;
        restarted.client.apply('cart');
        await settle();
        expect([...laptop.cart.entries.keys()]).toEqual(['k1', 'k2']);
    });

    test('never deletes an entry the device cannot show', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        const phone = createDevice(SyncEngine.start('join'));
        phone.cart.hidden.add('gone');
        await connect(laptop, tokens.first);
        await connect(phone, tokens.second);

        laptop.cart.set('gone', { q: 1, t: snapshot('Sponge') });
        laptop.cart.set('k1', { q: 1, t: snapshot('Diamond') });
        await settle();
        expect([...phone.cart.entries.keys()]).toEqual(['k1']);

        phone.cart.set('k1', { q: 5, t: snapshot('Diamond') });
        await settle();
        expect([...laptop.cart.entries]).toEqual([['gone', { q: 1, t: snapshot('Sponge') }], ['k1', { q: 5, t: snapshot('Diamond') }]]);
    });

    test('a refused change is dropped and reported, and does not block later changes', async () => {
        const laptop = createDevice(SyncEngine.start('create'));
        await connect(laptop, tokens.first);
        for (let index = 0; index < 501; index++) { laptop.watchlist.entries.set(`item-${index}`, { addedAt: 1 }); }
        laptop.watchlist.onChange();
        await settle();
        expect(laptop.refused).toContain('limit');

        laptop.watchlist.entries = new Map([['elytra', { addedAt: 1 }]]);
        laptop.watchlist.onChange();
        await settle();
        expect(laptop.engine.pending()).toEqual([]);
        expect(stub.account(accountId).state.rows("SELECT k FROM entry WHERE c = 'watchlist' AND v <> ''")).toEqual([{ k: 'elytra' }]);
    });
});

describe('sync client without a store', () => {
    test('passes on presence (a position, and that the player is gone), and sends queued operations once welcomed and the socket takes them', () => {
        const presences: unknown[] = [];
        const sent: ClientMessage[] = [];
        let open = false;
        const client = createSyncClient({
            engine: SyncEngine.start('create'),
            adapters: [],
            send: (message) => {
                if (open) { sent.push(message); }
                return open;
            },
            save: () => { /* kept in the engine */ },
            onPresence: (presence) => { presences.push(presence); },
        });
        const presence = { type: 'presence', deviceId: 'mod', player: 'Steve', x: 1, y: 64, z: 2, world: 'overworld', at: 1 } as const;

        const gone = { type: 'presence', deviceId: 'mod', player: 'Steve', gone: true, at: 2 } as const;

        client.receive(presence);
        client.receive(gone);
        client.localChanged('cart');
        client.apply('cart');
        client.queue([]);
        client.queue([{ c: 'progress', k: 'a', v: true }]);
        client.receive({ type: 'welcome', deviceId: 'web', rev: 0, full: true, entries: [], applied: [], watchers: 1 });
        expect(presences).toEqual([presence, gone]);
        expect(sent).toEqual([]);

        open = true;
        client.queue([{ c: 'progress', k: 'b', v: true }]);
        expect(sent.flatMap(message => (message.type === 'ops' ? message.ops.map(op => op.k) : []))).toEqual(['a', 'b']);

        client.disconnected();
        expect(client.isOnline()).toBe(false);
    });

    test('passes on that the account\'s devices changed, which changes no synced data', () => {
        const changes: unknown[] = [];
        let saved = 0;
        const client = createSyncClient({
            engine: SyncEngine.start('create'),
            adapters: [],
            send: () => true,
            save: () => { saved += 1; },
            onDevices: (change) => { changes.push(change); },
        });

        client.receive({ type: 'devices', joined: 'mod' });
        client.receive({ type: 'devices' });

        expect(changes).toEqual([{ type: 'devices', joined: 'mod' }, { type: 'devices' }]);
        expect(saved).toBe(0);
    });
});
function snapshot(result: string): object {
    return { result, x: 1, y: 64, z: 2, world: 'overworld', resultAmount: 1, costs: [{ name: 'Emerald', amount: 1 }] };
}
