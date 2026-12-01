/**
 * A minimal D1 database for unit tests: the binding API the Workers use
 * (`prepare`/`bind`/`all`/`run`/`batch`) over Node's built-in SQLite,
 * with the Worker's migrations applied. Real SQL (including `json_each` and
 * `->>`), no Miniflare.
 * @module tests/helpers/d1-stub
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

type Row = Record<string, unknown>;

/** A prepared statement with its bound values */
export interface D1StubStatement {
    bind: (...values: readonly SQLInputValue[]) => D1StubStatement;
    all: () => Promise<{ results: Row[]; success: true }>;
    run: () => Promise<{ success: true; meta: { changes: number } }>;
}

/** The stub database: the D1 binding plus direct access for test setup and assertions */
export interface D1Stub {
    prepare: (query: string) => D1StubStatement;
    batch: (statements: readonly unknown[]) => Promise<unknown[]>;
    /** Run SQL directly (test setup) */
    exec: (sql: string) => void;
    /** Rows of a query (assertions) */
    rows: (sql: string, ...values: readonly SQLInputValue[]) => Row[];
    /** Every statement executed through the binding, in order */
    readonly executed: string[];
}

/**
 * Create an in-memory D1 database with the migrations in `migrationsDirectory` applied
 * @param migrationsDirectory - Directory (URL or path) with `*.sql` files, applied in name order
 */
export function createD1Stub(migrationsDirectory: URL | string): D1Stub {
    const database = new DatabaseSync(':memory:');
    const directory = migrationsDirectory instanceof URL ? fileURLToPath(migrationsDirectory) : migrationsDirectory;
    for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).toSorted((a, b) => a.localeCompare(b))) {
        database.exec(readFileSync(path.join(directory, file), 'utf8'));
    }

    const executed: string[] = [];
    const bound = new WeakMap<object, { sql: string; values: readonly SQLInputValue[] }>();

    function runSync(sql: string, values: readonly SQLInputValue[]): { changes: number } {
        executed.push(sql);
        return { changes: Number(database.prepare(sql).run(...values).changes) };
    }

    function statement(sql: string, values: readonly SQLInputValue[]): D1StubStatement {
        const prepared: D1StubStatement = {
            bind: (...next) => statement(sql, next),
            all: () => {
                executed.push(sql);
                return Promise.resolve({ results: database.prepare(sql).all(...values), success: true });
            },
            run: () => Promise.resolve({ success: true, meta: runSync(sql, values) }),
        };
        bound.set(prepared, { sql, values });
        return prepared;
    }

    return {
        prepare: sql => statement(sql, []),
        batch: (statements) => {
            database.exec('BEGIN');
            try {
                const results = statements.map((entry) => {
                    const call = typeof entry === 'object' && entry !== null ? bound.get(entry) : undefined;
                    if (!call) { throw new TypeError('batch() takes statements from prepare()'); }
                    return { success: true, meta: runSync(call.sql, call.values) };
                });
                database.exec('COMMIT');
                return Promise.resolve(results);
            } catch (error) {
                database.exec('ROLLBACK');
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
        },
        exec: sql => database.exec(sql),
        rows: (sql, ...values) => database.prepare(sql).all(...values),
        executed,
    };
}
