import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';

const MIGRATIONS = new URL('migrations/', import.meta.url);
const FILES = readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).toSorted((a, b) => a.localeCompare(b));

/**
 * An empty database: this folder has no `.sql` files, so the stub applies none
 * @returns The database
 */
function emptyDatabase(): D1Stub {
    return createD1Stub(new URL('./', import.meta.url));
}

function migration(file: string): string {
    return readFileSync(fileURLToPath(new URL(file, MIGRATIONS)), 'utf8');
}

function tables(database: D1Stub): string[] {
    return database.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
        .map(row => String(row['name']));
}

function rowCounts(database: D1Stub): Map<string, number> {
    return new Map(tables(database).map(name => [name, Number(database.rows(`SELECT count(*) AS n FROM "${name}"`)[0]?.['n'])]));
}

/**
 * Put a row in every empty table, in the order they were created, so a reference to an
 * earlier table finds its row: 1 for numbers, 'x' for text
 * @param database - Database to fill
 */
function seed(database: D1Stub): void {
    for (const [name, count] of rowCounts(database)) {
        if (count > 0) { continue; }
        const columns = database.rows(`PRAGMA table_info("${name}")`);
        const names = columns.map(column => `"${String(column['name'])}"`);
        const values = columns.map(column => (/INT|REAL/iu.test(String(column['type'])) ? '1' : "'x'"));
        database.exec(`INSERT INTO "${name}" (${names.join(', ')}) VALUES (${values.join(', ')})`);
    }
}

/**
 * A statement that opens or ends a transaction, at the start of a line. A trigger's body
 * (`CREATE TRIGGER … BEGIN` … `END;`) is not one: its BEGIN starts no statement of its own
 */
const TRANSACTION = /^ *(?:BEGIN(?: +\w+)* *;|COMMIT\b|END +TRANSACTION\b|ROLLBACK\b)/imu;

describe('history database migrations', () => {
    test('a transaction statement is told from a trigger body', () => {
        expect('BEGIN;\nCOMMIT;').toMatch(TRANSACTION);
        expect('  begin immediate transaction;').toMatch(TRANSACTION);
        expect('END TRANSACTION;').toMatch(TRANSACTION);
        expect('CREATE TRIGGER t AFTER INSERT ON a\nBEGIN\n  UPDATE b SET c = 1;\nEND;').not.toMatch(TRANSACTION);
    });

    test('are numbered 0001 upwards without gaps, and none opens a transaction (D1 refuses it)', () => {
        expect(FILES.map(file => file.slice(0, 5))).toEqual(FILES.map((_file, index) => `${String(index + 1).padStart(4, '0')}_`));
        for (const file of FILES) {
            expect(migration(file), file).not.toMatch(TRANSACTION);
        }
    });

    test('each applies on top of the schema of the ones before it', () => {
        const database = emptyDatabase();
        for (const file of FILES) {
            expect(() => { database.exec(migration(file)); }, file).not.toThrow();
        }
        expect(tables(database)).toEqual(tables(createD1Stub(MIGRATIONS)));
    });

    test('each applies on top of a database with rows in every table, and keeps them', () => {
        const database = emptyDatabase();
        for (const file of FILES) {
            seed(database);
            const before = rowCounts(database);
            expect(() => { database.exec(migration(file)); }, file).not.toThrow();
            const after = rowCounts(database);
            for (const [name, count] of before) {
                expect(after.get(name), `${file}: ${name}`).toBeGreaterThanOrEqual(count);
            }
        }
    });
});
