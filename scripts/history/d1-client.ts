/**
 * Client for the Cloudflare D1 HTTP API, used by the price history snapshot
 * job (ADR-029). The job runs in GitHub Actions; the token only needs the
 * "D1: Edit" permission.
 * @module scripts/history/d1-client
 */

import { z } from 'zod/mini';

/** Runs one SQL statement */
export interface D1Client {
    /**
     * Run a statement with numbered parameters (`?1`, `?2`, …)
     * @param sql - SQL statement
     * @param parameters - Values for the parameters
     * @returns Result rows (empty for writes)
     */
    query: (sql: string, parameters?: readonly (string | number)[]) => Promise<Record<string, unknown>[]>;
}

/** Options for {@link createD1Client} */
export interface D1ClientOptions {
    readonly accountId: string;
    readonly databaseId: string;
    readonly token: string;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
}

const API_BASE = 'https://api.cloudflare.com/client/v4';

const QueryResponseSchema = z.looseObject({
    success: z.boolean(),
    errors: z._default(z.array(z.looseObject({ message: z.string() })), []),
    result: z._default(z.array(z.looseObject({ results: z._default(z.array(z.record(z.string(), z.unknown())), []) })), []),
});

/**
 * Create a client for one D1 database
 * @param options - Account, database, API token
 * @returns The client; failed requests and SQL errors reject with the API's message
 */
export function createD1Client(options: D1ClientOptions): D1Client {
    const url = `${API_BASE}/accounts/${encodeURIComponent(options.accountId)}/d1/database/${encodeURIComponent(options.databaseId)}/query`;
    const send = options.fetch ?? fetch;
    return {
        async query(sql, parameters = []) {
            const response = await send(url, {
                method: 'POST',
                headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ sql, params: parameters }),
            });
            const body: unknown = await response.json().catch((error: unknown) => error);
            const parsed = QueryResponseSchema.safeParse(body);
            if (!response.ok || !parsed.success || !parsed.data.success) {
                const messages = parsed.success ? parsed.data.errors.map(error => error.message).join('; ') : 'unexpected response';
                throw new Error(`D1 query failed (HTTP ${String(response.status)}): ${messages}`);
            }
            return parsed.data.result.flatMap(result => result.results);
        },
    };
}
