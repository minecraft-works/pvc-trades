import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../contracts/limits.js';
import { formatPairingCode, normalizePairingCode, splitToken } from '../contracts/sync-tokens.js';
import { parseValue } from '../contracts/sync-values.js';
import type { CartItem, FavoriteItem, Trade } from '../types.js';
import { parseSnapshot, SyncEngine } from './sync-engine.js';
import { canonicalJson, cartEntries, hiddenEntries, hiddenItems, prefsEntries, prefsOf, sameEntries, watchlistEntries, watchlistItems } from './sync-entries.js';

const TRADE = {
    x: 10, y: 64, z: -20, world: 'overworld',
    item1: { type: 'EMERALD', name: '', amount: 3 }, item2: { type: 'DIAMOND', name: '', amount: 1 },
    resultItem: { type: 'ELYTRA', name: '', amount: 1 },
    resultName: 'Elytra', resultAmount: 1, costName: 'Emerald', shopName: 'Wings', shopOwner: 'Ann',
} as unknown as Trade;

describe('sync entries', () => {
    test('a cart entry carries the quantity and what the game mod needs to show the trade', () => {
        const entries = cartEntries([{ trade: TRADE, quantity: 2 }] satisfies CartItem[]);
        expect([...entries.values()]).toEqual([{
            q: 2,
            t: { x: 10, y: 64, z: -20, world: 'overworld', result: 'Elytra', resultAmount: 1, costs: [{ name: 'Emerald', amount: 3 }, { name: 'Diamond', amount: 1 }], shop: 'Wings', owner: 'Ann' },
        }]);
    });

    test('a cart entry names its world as the protocol does, not as the feed does', () => {
        const worlds = ['World', 'World_nether'].map(world => [...cartEntries([{ trade: { ...TRADE, world }, quantity: 1 }]).values()]);
        expect(worlds.map(([value]) => (value as { t: { world: string } } | undefined)?.t.world)).toEqual(['overworld', 'the_nether']);
    });

    test('leaves out entries the server would refuse', () => {
        const longKey = { ...TRADE, resultName: 'x'.repeat(SYNC_LIMITS.MAX_KEY_CHARS) } as Trade;
        expect(cartEntries([{ trade: longKey, quantity: 1 }]).size).toBe(0);
    });

    test('watchlist, hidden shops and preferences survive the trip through entries', () => {
        const watched: FavoriteItem[] = [{ itemName: 'elytra', addedAt: 5, alert: false }, { itemName: 'dirt', addedAt: 6 }];
        expect(watchlistItems(watchlistEntries(watched))).toEqual(watched);

        const hidden = [{ kind: 'owner', owner: 'Ann' }, { kind: 'shop', owner: 'Bob', name: 'Bob\'s', place: '1,2,3,overworld' }] as const;
        expect([...hiddenEntries(hidden).keys()]).toEqual(['owner:ann', 'shop:1,2,3,overworld']);
        expect(hiddenItems(hiddenEntries(hidden))).toEqual(hidden);

        expect(prefsOf(prefsEntries({ player: ' Steve ', flipAlerts: true }))).toEqual({ player: 'Steve', flipAlerts: true });
        expect(prefsEntries({ player: '', flipAlerts: false }).size).toBe(0);
    });

    test('compares values whatever the order of their keys', () => {
        expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
        expect(sameEntries(new Map([['k', { a: 1, b: 2 }]]), new Map([['k', { b: 2, a: 1 }]]))).toBe(true);
        expect(sameEntries(new Map([['k', 1]]), new Map([['j', 1]]))).toBe(false);
    });
});

describe('sync engine', () => {
    test('splits a large upload into messages within the size and count limits', () => {
        const engine = SyncEngine.start('create');
        const value = { q: 1, t: { x: 1, y: 2, z: 3, world: 'overworld', result: 'r'.repeat(120), resultAmount: 1, costs: [{ name: 'c'.repeat(120), amount: 1 }] } };
        engine.localChanged('cart', new Map(Array.from({ length: 60 }, (_, index) => [`key-${index}`.padEnd(150, '-'), value])));

        const messages = engine.pending();
        expect(messages.length).toBeGreaterThan(1);
        for (const message of messages) {
            expect(JSON.stringify({ type: 'ops', id: message.id, ops: message.ops }).length).toBeLessThanOrEqual(SYNC_LIMITS.MAX_MESSAGE_BYTES);
        }
        expect(messages.flatMap(message => message.ops)).toHaveLength(60);
    });

    test('a joining device sends nothing before it showed the account data', () => {
        const engine = SyncEngine.start('join');
        expect(engine.localChanged('watchlist', new Map([['dirt', { addedAt: 1 }]]))).toEqual([]);
        expect(engine.isReconciled('watchlist')).toBe(false);
    });

    test('its saved state restores the same engine, and invalid saved state is refused', () => {
        const engine = SyncEngine.start('create');
        engine.localChanged('prefs', new Map([['player', 'Steve']]));
        engine.receive({ type: 'welcome', deviceId: 'd', rev: 3, full: true, entries: [{ c: 'watchlist', k: 'elytra', v: { addedAt: 1 } }], applied: [], watchers: 0 });

        const restored = new SyncEngine(parseSnapshot(structuredClone(engine.snapshot())) ?? SyncEngine.start('join').snapshot());
        expect(restored.revision).toBe(3);
        expect([...restored.desired('watchlist')]).toEqual([['elytra', { addedAt: 1 }]]);
        expect(restored.pending()).toEqual(engine.pending());
        expect(parseSnapshot({ known: 'none', baseline: {}, pending: [] })).toBeUndefined();
    });
});

describe('sync protocol', () => {
    test('reads pairing codes as people type them', () => {
        expect(normalizePairingCode('abcd-efgh')).toBe('ABCDEFGH');
        expect(normalizePairingCode(' 0OIL 1234 ')).toBe('00111234');
        expect(normalizePairingCode('ABCDEFG')).toBeUndefined();
        expect(normalizePairingCode('ABCDEFGU')).toBeUndefined();
        expect(formatPairingCode('ABCDEFGH')).toBe('ABCD-EFGH');
    });

    test('splits a token into account id and secret', () => {
        const token = `${'a'.repeat(22)}.${'b'.repeat(43)}`;
        expect(splitToken(token)).toEqual({ accountId: 'a'.repeat(22), secret: 'b'.repeat(43) });
        expect(splitToken('a.b')).toBeUndefined();
    });

    test('refuses values over 1 kB and keys a collection does not have', () => {
        expect(parseValue('prefs', 'player', 'Steve')).toBe('Steve');
        expect(parseValue('prefs', 'colour', 'red')).toBeUndefined();
        expect(parseValue('hidden', 'owner:x', { owner: 'x', name: 'n'.repeat(128), place: 'p'.repeat(100) })).toBeDefined();
        const big = { q: 1, t: { x: 1, y: 1, z: 1, world: 'w'.repeat(64), result: 'r'.repeat(128), resultAmount: 1, costs: [{ name: 'c'.repeat(128), amount: 1 }, { name: 'd'.repeat(128), amount: 1 }], shop: 's'.repeat(64), owner: 'o'.repeat(64) } };
        expect(new TextEncoder().encode(JSON.stringify(big)).byteLength).toBeLessThan(SYNC_LIMITS.MAX_VALUE_BYTES);
        expect(parseValue('cart', 'k', big)).toBeDefined();
    });

    test('takes a route of a full cart of the longest keys', () => {
        const order = Array.from({ length: 60 }, (_unused, index) => String(index).padEnd(SYNC_LIMITS.MAX_KEY_CHARS, 'k'));
        expect(parseValue('route', 'plan', { order, at: 1_796_735_000_000, mode: 'static', fixed: 60 })).toBeDefined();
        expect(parseValue('cart', 'k', { q: 1, t: { x: 1, y: 1, z: 1, world: 'overworld', result: 'r', resultAmount: 1, costs: [{ name: 'c'.repeat(2000), amount: 1 }] } })).toBeUndefined();
    });
});
