/**
 * A D1 client over the D1 stub database for the snapshot job's tests: the
 * job's real SQL runs on SQLite, a batch in one transaction as on D1.
 * @module scripts/history/stub-client
 */

import { type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';

/**
 * A client that runs every batch twice: what a retry does when the first
 * try was applied and only its answer was lost
 * @param client - Client to wrap
 * @returns The wrapping client
 */
export function replayingClient(client: D1Client): D1Client {
    return { ...client, batch: async (statements) => { await client.batch(statements); await client.batch(statements); } };
}

/**
 * A client over a stub database; the stub runs the job's own SQL
 * @param database - Stub database
 * @returns A client that runs statements on it
 */
export function stubClient(database: D1Stub): D1Client {
    return {
        query: async (sql, parameters = []) => {
            const { results } = await database.prepare(sql).bind(...parameters).all();
            return results;
        },
        batch: async (statements) => {
            await database.batch(statements.map(statement => database.prepare(statement.sql).bind(...(statement.parameters ?? []))));
        },
    };
}
