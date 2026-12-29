import { describe, expect, test } from 'vitest';

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import type { CartItem } from '../cart/cart-item.js';
import { SYNC_LIMITS } from '../contracts/limits.js';
import type { FavoriteItem } from '../favorites/favorite-item.js';
import type { Trade } from '../types.js';
import { parseSnapshot, SyncEngine } from './sync-engine.js';
import { bookmarkEntries, bookmarkItems, canonicalJson, cartEntries, cartQuantity, hiddenEntries, hiddenItems, prefsEntries, prefsOf, progressEntries, sameEntries, watchlistEntries, watchlistItems } from './sync-entries.js';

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

    test('reads the quantity of a synced cart entry, and nothing from another value', () => {
        const [entry] = cartEntries([{ trade: TRADE, quantity: 7 }]).values();
        expect(cartQuantity(entry)).toBe(7);
        expect(cartQuantity({ q: 7 })).toBeUndefined();
    });

    test('collected stops are entries set to true', () => {
        expect([...progressEntries(new Set(['a', 'b']))]).toEqual([['a', true], ['b', true]]);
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

        const bookmarks: BookmarkItem[] = [
            { id: 'bm_1', x: 120, y: 64, z: -340, world: 'overworld', label: 'Iron farm', color: '#38f2a8', addedAt: 10 },
            { id: 'bm_2', x: 0, y: 70, z: 0, world: 'the_nether', color: '#ff55aa', addedAt: 20, disabled: true },
        ];
        expect(bookmarkItems(bookmarkEntries(bookmarks))).toEqual(bookmarks);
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
