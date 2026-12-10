/**
 * The parts of a D1 database binding the history database's users need: the
 * history Worker, and the sync Worker, which writes the map art pictures
 * there (ADR-049). Tests implement them over Node's SQLite
 * (tests/helpers/d1-stub.ts).
 *
 * @module workers/history/d1
 */

/** The part of a D1 prepared statement used here */
export interface D1PreparedStatement {
    bind: (...values: readonly (string | number)[]) => D1PreparedStatement;
    all: () => Promise<{ results: readonly Record<string, unknown>[] }>;
    run: () => Promise<unknown>;
}

/** The part of a D1 database binding used here */
export interface D1Database {
    prepare: (query: string) => D1PreparedStatement;
    batch: (statements: readonly D1PreparedStatement[]) => Promise<unknown>;
}
