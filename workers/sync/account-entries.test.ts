import { DatabaseSync } from 'node:sqlite';

import { describe, expect, test } from 'vitest';

import { ENTRY_SCHEMA, EntryTable, normalizeOps, opsAsEntries, toEntries } from './account-entries.js';
import type { SqlStorage, SqlValue } from './runtime.js';

/**
 * An entry table over an in-memory SQLite database
 * @returns The table
 */
function table(): EntryTable {
    const database = new DatabaseSync(':memory:');
    const sql: SqlStorage = {
        exec: (query, ...bindings) => {
            const rows = database.prepare(query).all(...bindings) as Record<string, SqlValue>[];
            return { toArray: () => rows };
        },
    };
    for (const statement of ENTRY_SCHEMA) { sql.exec(statement); }
    return new EntryTable(sql);
}

describe('operations', () => {
    test('are validated: one invalid value refuses them all', () => {
        expect(normalizeOps([{ c: 'progress', k: 'a', v: true }, { c: 'cart', k: 'b', v: { q: 1 } }])).toBeUndefined();
    });

    test('keep the last per entry, and a deletion is an empty value', () => {
        expect(normalizeOps([
            { c: 'prefs', k: 'player', v: 'Ann' },
            { c: 'progress', k: 'a' },
            { c: 'prefs', k: 'player', v: 'Bob' },
        ])).toEqual([{ c: 'prefs', k: 'player', json: '"Bob"' }, { c: 'progress', k: 'a', json: '' }]);
    });

    test('read back as entries, a deletion without a value', () => {
        expect(opsAsEntries([{ c: 'prefs', k: 'player', json: '"Bob"' }, { c: 'progress', k: 'a', json: '' }]))
            .toEqual([{ c: 'prefs', k: 'player', v: 'Bob' }, { c: 'progress', k: 'a' }]);
    });
});

describe('rows', () => {
    test('of a collection this version doesn\'t know are left out', () => {
        expect(toEntries([{ c: 'notes', k: 'x', v: '1' }, { c: 'progress', k: 'a', v: 'true' }, { c: 'watchlist', k: 'b', v: '' }]))
            .toEqual([{ c: 'progress', k: 'a', v: true }, { c: 'watchlist', k: 'b' }]);
    });
});

describe('the entry table', () => {
    test('an operation changes something when it sets another value or deletes an entry that is there', () => {
        const entries = table();
        entries.write([{ c: 'prefs', k: 'player', json: '"Ann"' }], { rev: 1, now: 1 });

        expect(entries.changing([
            { c: 'prefs', k: 'player', json: '"Ann"' },
            { c: 'prefs', k: 'flipAlerts', json: '' },
            { c: 'prefs', k: 'player', json: '' },
        ])).toEqual([{ c: 'prefs', k: 'player', json: '' }]);
    });

    test('lists everything there, or what changed after a revision with deletions', () => {
        const entries = table();
        entries.write([{ c: 'progress', k: 'a', json: 'true' }, { c: 'progress', k: 'b', json: 'true' }], { rev: 1, now: 1 });
        entries.write([{ c: 'progress', k: 'a', json: '' }], { rev: 2, now: 2 });

        expect(entries.all()).toEqual([{ c: 'progress', k: 'b', v: true }]);
        expect(entries.since(1)).toEqual([{ c: 'progress', k: 'a' }]);
    });

    test('names a collection over its limit', () => {
        const entries = table();
        entries.write([{ c: 'prefs', k: 'player', json: '"Ann"' }, { c: 'prefs', k: 'flipAlerts', json: 'true' }, { c: 'prefs', k: 'x', json: '1' }], { rev: 1, now: 1 });

        expect(entries.overLimit(['progress', 'prefs'])).toBe('prefs');
        expect(entries.overLimit(['progress'])).toBeUndefined();
    });

    test('forgets deletions made before a time, and says the newest revision forgotten', () => {
        const entries = table();
        entries.write([{ c: 'progress', k: 'a', json: '' }], { rev: 3, now: 10 });
        entries.write([{ c: 'progress', k: 'b', json: '' }], { rev: 4, now: 20 });

        expect(entries.pruneDeleted(15)).toBe(3);
        expect(entries.since(0)).toEqual([{ c: 'progress', k: 'b' }]);
        expect(entries.pruneDeleted(15)).toBeUndefined();
    });
});
