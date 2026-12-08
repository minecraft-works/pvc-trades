import { beforeEach, describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../../src/sync/sync-protocol.js';
import { createSyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { AccountStore } from './account-store.js';

const SNAPSHOT = { x: 1, y: 64, z: 2, world: 'overworld', result: 'Diamond', resultAmount: 1, costs: [{ name: 'Emerald', amount: 3 }] };

function createStore(): { store: AccountStore; clock: { now: number } } {
    const { storage } = createSyncWorkerStub().account('test').state;
    const clock = { now: 1_000_000 };
    const store = new AccountStore({ sql: storage.sql, transaction: work => storage.transactionSync(work), now: () => clock.now });
    store.migrate();
    store.init('A'.repeat(22));
    return { store, clock };
}

describe('AccountStore', () => {
    let store: AccountStore;
    let clock: { now: number };

    beforeEach(() => {
        ({ store, clock } = createStore());
    });

    test('applies operations under one new revision and returns what changed', () => {
        const result = store.apply([
            { c: 'cart', k: 'key-1', v: { q: 2, t: SNAPSHOT } },
            { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } },
        ]);

        expect(result).toEqual({
            ok: true,
            rev: 1,
            entries: [{ c: 'cart', k: 'key-1', v: { q: 2, t: SNAPSHOT } }, { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } }],
        });
        expect(store.revision()).toBe(1);
    });

    test('the last write of an entry wins, and writing the same value changes nothing', () => {
        store.apply([{ c: 'prefs', k: 'player', v: 'Steve' }]);
        store.apply([{ c: 'prefs', k: 'player', v: 'Alex' }, { c: 'prefs', k: 'player', v: 'Notch' }]);

        expect(store.apply([{ c: 'prefs', k: 'player', v: 'Notch' }])).toEqual({ ok: true, rev: 2, entries: [] });
        expect(store.changesSince(undefined).entries).toEqual([{ c: 'prefs', k: 'player', v: 'Notch' }]);
    });

    test('refuses all operations of a message when one value is invalid', () => {
        const result = store.apply([
            { c: 'watchlist', k: 'elytra', v: { addedAt: 5 } },
            { c: 'progress', k: 'key-1', v: 'yes' },
        ]);

        expect(result).toEqual({ ok: false, code: 'invalid' });
        expect(store.changesSince(undefined).entries).toEqual([]);
    });

    test('refuses keys a collection does not have', () => {
        expect(store.apply([{ c: 'route', k: 'other', v: { order: [], at: 1 } }])).toEqual({ ok: false, code: 'invalid' });
        expect(store.apply([{ c: 'prefs', k: 'theme', v: 'dark' }])).toEqual({ ok: false, code: 'invalid' });
    });

    test('refuses a message that would put too many entries in a collection, and keeps the rest unchanged', () => {
        const ops = Array.from({ length: 60 }, (_, index) => ({ c: 'progress' as const, k: `key-${index}`, v: true }));
        expect(store.apply(ops)).toMatchObject({ ok: true });

        expect(store.apply([{ c: 'progress', k: 'key-60', v: true }])).toEqual({ ok: false, code: 'limit' });
        expect(store.changesSince(undefined).entries).toHaveLength(60);
        expect(store.revision()).toBe(1);
    });

    test('a deleted entry stops counting towards the limit', () => {
        const ops = Array.from({ length: 60 }, (_, index) => ({ c: 'progress' as const, k: `key-${index}`, v: true }));
        store.apply(ops);

        expect(store.apply([{ c: 'progress', k: 'key-0' }, { c: 'progress', k: 'key-60', v: true }])).toMatchObject({ ok: true, rev: 2 });
    });

    test('deleting a missing entry changes nothing', () => {
        expect(store.apply([{ c: 'hidden', k: 'owner:ann' }])).toEqual({ ok: true, rev: 0, entries: [] });
    });

    test('sends the changes after a revision, deletions included', () => {
        store.apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }, { c: 'watchlist', k: 'b', v: { addedAt: 2 } }]);
        store.apply([{ c: 'watchlist', k: 'a' }]);

        expect(store.changesSince(1)).toEqual({ rev: 2, full: false, entries: [{ c: 'watchlist', k: 'a' }] });
        expect(store.changesSince(2)).toEqual({ rev: 2, full: false, entries: [] });
    });

    test('sends every entry when the revision is unknown, ahead or older than forgotten deletions', () => {
        store.apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }, { c: 'watchlist', k: 'b', v: { addedAt: 2 } }]);
        store.apply([{ c: 'watchlist', k: 'a' }]);
        const all = { rev: 2, full: true, entries: [{ c: 'watchlist', k: 'b', v: { addedAt: 2 } }] };

        expect(store.changesSince(undefined)).toEqual(all);
        expect(store.changesSince(7)).toEqual(all);

        clock.now += SYNC_LIMITS.TOMBSTONE_TTL_MS + 1;
        store.prune();
        expect(store.changesSince(1)).toEqual(all);
        expect(store.changesSince(2)).toEqual({ rev: 2, full: false, entries: [] });
    });

    test('pruning keeps recent deletions', () => {
        store.apply([{ c: 'watchlist', k: 'a', v: { addedAt: 1 } }]);
        store.apply([{ c: 'watchlist', k: 'a' }]);
        store.prune();

        expect(store.changesSince(1).entries).toEqual([{ c: 'watchlist', k: 'a' }]);
    });

    test('allows at most 10 devices and finds a device by the hash of its secret', () => {
        for (let index = 0; index < SYNC_LIMITS.MAX_DEVICES; index++) {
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
        store.addDevice({ id: 'd1', hash: 'h1', name: 'Phone', kind: 'web' });
        clock.now += SYNC_LIMITS.ACCOUNT_TTL_MS - 1;
        expect(store.isExpired()).toBe(false);
        store.authenticate('h1');

        clock.now += SYNC_LIMITS.ACCOUNT_TTL_MS - 1;
        expect(store.isExpired()).toBe(false);
        clock.now += 2;
        expect(store.isExpired()).toBe(true);
    });

    test('starts only once', () => {
        expect(store.init('B'.repeat(22))).toBe(false);
        expect(store.accountId()).toBe('A'.repeat(22));
    });
});
