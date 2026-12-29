import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { COLLECTION_LIMITS, EntrySchema, isDeletion, knownEntries, parseValue, ReceivedEntrySchema, valueSchema } from './sync-values.js';

const wide = (length: number): string => '\u20AC'.repeat(length);
const TRADE = { x: 1, y: 64, z: -2.5, world: 'overworld', result: 'Elytra', resultAmount: 1, costs: [{ name: 'Diamond', amount: 32 }] };

describe('parseValue', () => {
    test('refuses values over 1 kB and keys a collection does not have', () => {
        expect(parseValue('prefs', 'player', 'Steve')).toBe('Steve');
        expect(parseValue('prefs', 'colour', 'red')).toBeUndefined();
        expect(parseValue('hidden', 'owner:x', { owner: 'x', name: 'n'.repeat(128), place: 'p'.repeat(100) })).toBeDefined();
        const big = { q: 1, t: { x: 1, y: 1, z: 1, world: 'w'.repeat(64), result: 'r'.repeat(128), resultAmount: 1, costs: [{ name: 'c'.repeat(128), amount: 1 }, { name: 'd'.repeat(128), amount: 1 }], shop: 's'.repeat(64), owner: 'o'.repeat(64) } };
        expect(new TextEncoder().encode(JSON.stringify(big)).byteLength).toBeLessThan(SYNC_LIMITS.MAX_VALUE_BYTES);
        expect(parseValue('cart', 'k', big)).toBeDefined();
    });

    test('counts bytes, not characters: names of the longest lengths in a three-byte script are too large', () => {
        const cart = { q: 1, t: { ...TRADE, world: wide(64), result: wide(128), costs: [{ name: wide(128), amount: 1 }, { name: wide(128), amount: 1 }], shop: wide(64), owner: wide(64) } };
        expect(v.safeParse(valueSchema('cart', 'k') ?? v.never(), cart).success).toBe(true);
        expect(parseValue('cart', 'k', cart)).toBeUndefined();
    });

    test('takes a route of a full cart of the longest keys', () => {
        const order = Array.from({ length: COLLECTION_LIMITS.cart }, (_unused, index) => String(index).padEnd(SYNC_LIMITS.MAX_KEY_CHARS, 'k'));
        expect(parseValue('route', 'plan', { order, at: 1_796_735_000_000, mode: 'static', fixed: 60 })).toBeDefined();
        expect(parseValue('route', 'plan', { order: [...order, 'one more'], at: 1 })).toBeUndefined();
        expect(parseValue('cart', 'k', { q: 1, t: { ...TRADE, costs: [{ name: 'c'.repeat(2000), amount: 1 }] } })).toBeUndefined();
    });

    test('a route is only the key plan, with a known mode and at most a cart of fixed steps', () => {
        expect(parseValue('route', 'plan', { order: [], at: 1 })).toEqual({ order: [], at: 1 });
        expect(parseValue('route', 'other', { order: [], at: 1 })).toBeUndefined();
        expect(parseValue('route', 'plan', { order: [], at: 1, mode: 'shortest' })).toBeUndefined();
        expect(parseValue('route', 'plan', { order: [], at: 1, fixed: COLLECTION_LIMITS.cart + 1 })).toBeUndefined();
    });

    test('a cart entry holds 0 to 9999 of a trade with one or two costs', () => {
        expect(parseValue('cart', 'k', { q: 0, t: TRADE })).toEqual({ q: 0, t: TRADE });
        expect(parseValue('cart', 'k', { q: 10_000, t: TRADE })).toBeUndefined();
        expect(parseValue('cart', 'k', { q: 1, t: { ...TRADE, costs: [] } })).toBeUndefined();
        expect(parseValue('cart', 'k', { q: 1, t: { ...TRADE, costs: [...TRADE.costs, ...TRADE.costs, ...TRADE.costs] } })).toBeUndefined();
    });

    test('progress is only true, a watched item has a time, prefs know two keys', () => {
        expect(parseValue('progress', 'k', true)).toBe(true);
        expect(parseValue('progress', 'k', false)).toBeUndefined();
        expect(parseValue('watchlist', 'beacon', { addedAt: 1, alert: true })).toEqual({ addedAt: 1, alert: true });
        expect(parseValue('watchlist', 'beacon', { addedAt: 0 })).toBeUndefined();
        expect(parseValue('prefs', 'flipAlerts', true)).toBe(true);
        expect(parseValue('prefs', 'player', 'p'.repeat(33))).toBeUndefined();
    });

    test('drops fields a value doesn\'t know', () => {
        expect(parseValue('watchlist', 'beacon', { addedAt: 5, colour: 'red' })).toEqual({ addedAt: 5 });
    });

    test('a bookmark holds block coordinates, a valid world, hex color, time added, and optional label, disabled flag, and linked Overworld/Nether coord', () => {
        const valid = { x: 120, y: 64, z: -340, world: 'overworld', label: 'Base', color: '#38f2a8', addedAt: 1, disabled: true, linked: { x: 15, y: 128, z: -43, world: 'the_nether' } };
        expect(parseValue('bookmarks', 'bm_1', valid)).toEqual(valid);
        expect(parseValue('bookmarks', 'bm_2', { x: 0, y: -64, z: 0, world: 'the_nether', color: '#ff55aa', addedAt: 5 })).toEqual({ x: 0, y: -64, z: 0, world: 'the_nether', color: '#ff55aa', addedAt: 5 });
        expect(parseValue('bookmarks', 'bm_bad_world', { ...valid, world: 'mars' })).toBeUndefined();
        expect(parseValue('bookmarks', 'bm_bad_color', { ...valid, color: 'red' })).toBeUndefined();
        expect(parseValue('bookmarks', 'bm_bad_y', { ...valid, y: 400 })).toBeUndefined();
        expect(parseValue('bookmarks', 'bm_bad_linked_world', { ...valid, linked: { x: 1, y: 64, z: 1, world: 'the_end' } })).toBeUndefined();
        expect(parseValue('bookmarks', 'bm_long_label', { ...valid, label: 'a'.repeat(SYNC_LIMITS.MAX_BOOKMARK_LABEL_CHARS + 1) })).toBeUndefined();
    });
});

describe('entries', () => {
    test('no value, or null from a JSON library that writes nulls, deletes; any other value sets', () => {
        expect(isDeletion({ c: 'progress', k: 'k' })).toBe(true);
        expect(isDeletion({ c: 'progress', k: 'k', v: null })).toBe(true);
        expect([false, 0, ''].map(value => isDeletion({ c: 'prefs', k: 'player', v: value }))).toEqual([false, false, false]);
    });

    test('an entry names a known collection and a key of 1 to 200 characters', () => {
        expect(v.safeParse(EntrySchema, { c: 'cart', k: 'k'.repeat(SYNC_LIMITS.MAX_KEY_CHARS) }).success).toBe(true);
        expect(v.safeParse(EntrySchema, { c: 'cart', k: 'k'.repeat(SYNC_LIMITS.MAX_KEY_CHARS + 1) }).success).toBe(false);
        expect(v.safeParse(EntrySchema, { c: 'cart', k: '' }).success).toBe(false);
        expect(v.safeParse(EntrySchema, { c: 'settings', k: 'k' }).success).toBe(false);
    });

    test('of the entries a server sends, only those of a known collection with a valid key are kept', () => {
        const received = [
            { c: 'settings', k: 'theme', v: 'dark' },
            { c: 'cart', k: '' },
            { c: 'watchlist', k: 'k'.repeat(SYNC_LIMITS.MAX_KEY_CHARS + 1) },
            { c: 'progress', k: 'a', v: true },
            { c: 'watchlist', k: 'beacon' },
            { c: 'prefs', k: 'player', v: null },
        ];

        expect(knownEntries(received)).toEqual([{ c: 'progress', k: 'a', v: true }, { c: 'watchlist', k: 'beacon' }, { c: 'prefs', k: 'player', v: null }]);
        expect(v.safeParse(ReceivedEntrySchema, received[0]).success).toBe(true);
    });
});
