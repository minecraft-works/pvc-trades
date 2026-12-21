import { beforeEach, describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { createSyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { AccountStore } from './account-store.js';

const SNAPSHOT = { x: 1, y: 64, z: 2, world: 'overworld', result: 'Diamond', resultAmount: 1, costs: [{ name: 'Emerald', amount: 3 }] };

function createStore(): { store: AccountStore; clock: { now: number } } {
    const { storage } = createSyncWorkerStub().account('test').state;
    const clock = { now: 1_000_000 };
    const store = new AccountStore({ sql: storage.sql, transaction: work => storage.transactionSync(work), now: () => clock.now });
    store.init('A'.repeat(22));
    store.addDevice({ id: 'd0', hash: 'h0', name: 'Laptop', kind: 'web' });
    return { store, clock };
}

describe('AccountStore', () => {
    let store: AccountStore;
    let clock: { now: number };
    let nextId: number;
    // Apply operations as device d0, each message with the next id
    const apply = (ops: Parameters<AccountStore['apply']>[0]): ReturnType<AccountStore['apply']> => store.apply(ops, { deviceId: 'd0', id: nextId++ });

    beforeEach(() => {
        ({ store, clock } = createStore());
        nextId = 1;
    });

    test('applies operations under one new revision and returns what changed', () => {
        const result = apply([
            { c: 'cart', k: 'key-1', v: { q: 2, t: SNAPSHOT } },
            { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } },
        ]);

        expect(result).toEqual({
            ok: true,
            rev: 1,
            entries: [{ c: 'cart', k: 'key-1', v: { q: 2, t: SNAPSHOT } }, { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } }],
            echo: [],
        });
        expect(store.revision()).toBe(1);
    });

    test('the last write of an entry wins, and writing the same value changes nothing', () => {
        apply([{ c: 'prefs', k: 'player', v: 'Steve' }]);
        apply([{ c: 'prefs', k: 'player', v: 'Alex' }, { c: 'prefs', k: 'player', v: 'Notch' }]);

        expect(apply([{ c: 'prefs', k: 'player', v: 'Notch' }])).toEqual({ ok: true, rev: 2, entries: [], echo: [] });
        expect(store.changesSince(undefined).entries).toEqual([{ c: 'prefs', k: 'player', v: 'Notch' }]);
    });

    test('refuses all operations of a message when one value is invalid', () => {
        const result = apply([
            { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } },
            { c: 'progress', k: 'key-1', v: 'yes' },
        ]);

        expect(result).toEqual({ ok: false, code: 'invalid' });
        expect(store.changesSince(undefined).entries).toEqual([]);
    });

    test('refuses keys a collection does not have', () => {
        expect(apply([{ c: 'route', k: 'other', v: { order: [], at: 1 } }])).toEqual({ ok: false, code: 'invalid' });
        expect(apply([{ c: 'prefs', k: 'theme', v: 'dark' }])).toEqual({ ok: false, code: 'invalid' });
    });

    test('refuses a message that would put too many entries in a collection, and keeps the rest unchanged', () => {
        const ops = Array.from({ length: 60 }, (_, index) => ({ c: 'cart' as const, k: `key-${index}`, v: { q: 1, t: SNAPSHOT } }));
        expect(apply(ops)).toMatchObject({ ok: true });

        expect(apply([{ c: 'cart', k: 'key-60', v: { q: 1, t: SNAPSHOT } }])).toEqual({ ok: false, code: 'limit' });
        expect(store.changesSince(undefined).entries).toHaveLength(60);
        expect(store.revision()).toBe(1);
    });

    test('a deleted entry stops counting towards the limit', () => {
        const ops = Array.from({ length: 60 }, (_, index) => ({ c: 'cart' as const, k: `key-${index}`, v: { q: 1, t: SNAPSHOT } }));
        apply(ops);

        expect(apply([{ c: 'cart', k: 'key-0' }, { c: 'cart', k: 'key-60', v: { q: 1, t: SNAPSHOT } }])).toMatchObject({ ok: true, rev: 2 });
    });

    test('deleting a missing entry changes nothing', () => {
        expect(apply([{ c: 'hidden', k: 'owner:ann' }])).toEqual({ ok: true, rev: 0, entries: [], echo: [] });
    });

    test('a stop ticked off is bought: its cart entry and the tick go, and the sender is told', () => {
        apply([{ c: 'cart', k: 'key-1', v: { q: 2, t: SNAPSHOT } }, { c: 'cart', k: 'key-2', v: { q: 1, t: SNAPSHOT } }]);

        expect(apply([{ c: 'progress', k: 'key-1', v: true }])).toEqual({
            ok: true,
            rev: 2,
            entries: [{ c: 'cart', k: 'key-1' }],
            echo: [{ c: 'cart', k: 'key-1' }, { c: 'progress', k: 'key-1' }],
        });
        expect(store.changesSince(undefined).entries).toEqual([{ c: 'cart', k: 'key-2', v: { q: 1, t: SNAPSHOT } }]);
        // A stale tick (the stop is gone already) changes nothing, but the sender still drops it
        expect(apply([{ c: 'progress', k: 'key-1', v: true }])).toEqual({ ok: true, rev: 2, entries: [], echo: [{ c: 'cart', k: 'key-1' }, { c: 'progress', k: 'key-1' }] });
    });

    test('sends the changes after a revision, deletions included', () => {
        apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }, { c: 'watchlist', k: 'b', v: { addedAt: 2 } }]);
        apply([{ c: 'watchlist', k: 'a' }]);

        expect(store.changesSince(1)).toEqual({ rev: 2, full: false, entries: [{ c: 'watchlist', k: 'a' }] });
        expect(store.changesSince(2)).toEqual({ rev: 2, full: false, entries: [] });
    });

    test('sends every entry when the revision is unknown, ahead or older than forgotten deletions', () => {
        apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }, { c: 'watchlist', k: 'b', v: { addedAt: 2 } }]);
        apply([{ c: 'watchlist', k: 'a' }]);
        const all = { rev: 2, full: true, entries: [{ c: 'watchlist', k: 'b', v: { addedAt: 2 } }] };

        expect(store.changesSince(undefined)).toEqual(all);
        expect(store.changesSince(7)).toEqual(all);

        clock.now += SYNC_LIMITS.TOMBSTONE_TTL_MS + 1;
        store.prune();
        expect(store.changesSince(1)).toEqual(all);
        expect(store.changesSince(2)).toEqual({ rev: 2, full: false, entries: [] });
    });

    test('pruning keeps recent deletions', () => {
        apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }]);
        apply([{ c: 'watchlist', k: 'a' }]);
        store.prune();

        expect(store.changesSince(1).entries).toEqual([{ c: 'watchlist', k: 'a' }]);
    });

    test('allows at most 10 devices and finds a device by the hash of its secret', () => {
        for (let index = 1; index < SYNC_LIMITS.MAX_DEVICES; index++) {
            expect(store.addDevice({ id: `d${index}`, hash: `h${index}`, name: `Device ${index}`, kind: 'web' })).toBe(true);
        }
        expect(store.addDevice({ id: 'd10', hash: 'h10', name: 'One more', kind: 'mod' })).toBe(false);

        expect(store.authenticate('h3')).toBe('d3');
        expect(store.authenticate('nope')).toBeUndefined();
        expect(store.removeDevice('d3')).toBe(true);
        expect(store.authenticate('h3')).toBeUndefined();
        expect(store.removeDevice('d3')).toBe(false);
    });

    test('expires after a year without use; a device that connects keeps it', () => {
        clock.now += SYNC_LIMITS.ACCOUNT_TTL_MS - 1;
        expect(store.isExpired()).toBe(false);
        store.authenticate('h0');

        clock.now += SYNC_LIMITS.ACCOUNT_TTL_MS - 1;
        expect(store.isExpired()).toBe(false);
        clock.now += 2;
        expect(store.isExpired()).toBe(true);
    });

    test('a message sent again is not applied again, so it cannot undo a later change of another device', () => {
        store.addDevice({ id: 'd1', hash: 'h1', name: 'Phone', kind: 'web' });
        store.apply([{ c: 'prefs', k: 'player', v: 'Steve' }], { deviceId: 'd0', id: 5 });
        store.apply([{ c: 'prefs', k: 'player', v: 'Alex' }], { deviceId: 'd1', id: 1 });

        expect(store.apply([{ c: 'prefs', k: 'player', v: 'Steve' }], { deviceId: 'd0', id: 5 })).toEqual({ ok: true, rev: 2, entries: [], echo: [] });
        expect(store.changesSince(undefined).entries).toEqual([{ c: 'prefs', k: 'player', v: 'Alex' }]);
        expect(store.appliedIds('d0')).toContain(5);
    });

    test('an object for an unknown id has no account and stores nothing', () => {
        const { state } = createSyncWorkerStub().account('unknown');
        const empty = new AccountStore({ sql: state.storage.sql, transaction: work => state.storage.transactionSync(work), now: () => 0 });
        expect(empty.accountId()).toBeUndefined();
        expect(state.rows("SELECT name FROM sqlite_master WHERE type = 'table'")).toEqual([]);
    });

    test('starts only once', () => {
        expect(store.init('B'.repeat(22))).toBe(false);
        expect(store.accountId()).toBe('A'.repeat(22));
    });
});
