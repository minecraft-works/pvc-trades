/**
 * Client for the Cloudflare D1 HTTP API, used by the price history snapshot
 * job (ADR-029). The job runs in GitHub Actions; the token only needs the
 * "D1: Edit" permission.
 * @module scripts/history/d1-client
 */

import * as v from 'valibot';

import { D1_REQUEST } from './job-constants.js';

/** One SQL statement with numbered parameters (`?1`, `?2`, …) */
export interface D1Statement {
    readonly sql: string;
    readonly parameters?: readonly (string | number)[];
}

/**
 * Runs SQL statements. A request that fails for a transient reason (network
 * error, timeout, HTTP 429 or 5xx) is sent again, so every statement passed
 * here must be safe to run twice: the first try may have been applied
 * (`INSERT OR IGNORE`, upserts, deletes, updates that match once).
 */
export interface D1Client {
    /**
     * Run a statement
     * @param sql - SQL statement
     * @param parameters - Values for the parameters
     * @returns Result rows (empty for writes)
     */
    query: (sql: string, parameters?: readonly (string | number)[]) => Promise<Record<string, unknown>[]>;
    /**
     * Run several statements in one request (D1 runs a batch in order, and rolls it back when one fails)
     * @param statements - At most {@link D1_REQUEST.STATEMENTS_PER_BATCH}; their rows are not returned
     */
    batch: (statements: readonly D1Statement[]) => Promise<void>;
}

/** Options for {@link createD1Client} */
export interface D1ClientOptions {
    readonly accountId: string;
    readonly databaseId: string;
    readonly token: string;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
    /** Waits before a retry; injected for tests */
    readonly sleep?: (milliseconds: number) => Promise<void>;
    /** Jitter source in [0, 1); injected for tests */
    readonly random?: () => number;
}

const API_BASE = 'https://api.cloudflare.com/client/v4';

const QueryResponseSchema = v.looseObject({
    success: v.boolean(),
    errors: v.optional(v.array(v.looseObject({ message: v.string() })), []),
    result: v.optional(v.array(v.looseObject({ results: v.optional(v.array(v.record(v.string(), v.unknown())), []) })), []),
});

const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;
const MS_PER_SECOND = 1000;

type Rows = Record<string, unknown>[];

/** The outcome of one try: rows, or an error worth another try (with the wait the server asked for) */
type Attempt = { readonly rows: Rows[] } | { readonly retry: Error; readonly waitMs: number | undefined };

/**
 * The wait a `Retry-After` header (seconds) asks for
 * @param header - Header value
 * @returns Milliseconds, capped at {@link D1_REQUEST.RETRY_MAX_MS}; undefined without a valid header
 */
function retryAfterMs(header: string | null): number | undefined {
    const seconds = header === null ? Number.NaN : Number(header);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * MS_PER_SECOND, D1_REQUEST.RETRY_MAX_MS) : undefined;
}

function toError(value: unknown): Error {
    return value instanceof Error ? value : new Error(String(value));
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * One request. Network errors, timeouts and HTTP 429/5xx are transient;
 * anything else that fails (SQL errors, bad credentials) is permanent and throws.
 * @param send - Fetch
 * @param request - URL and body
 * @param request.url - Query endpoint
 * @param request.token - API token
 * @param request.body - JSON body
 * @returns The rows per statement, or the transient error
 */
async function attemptOnce(send: typeof fetch, request: { url: string; token: string; body: string }): Promise<Attempt> {
    let response: Response;
    let text: string;
    try {
        response = await send(request.url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${request.token}`, 'Content-Type': 'application/json' },
            body: request.body,
            signal: AbortSignal.timeout(D1_REQUEST.TIMEOUT_MS),
        });
        text = await response.text();
    } catch (error) {
        return { retry: toError(error), waitMs: undefined };
    }
    const parsed = v.safeParse(QueryResponseSchema, parseJson(text));
    if (response.ok && parsed.success && parsed.output.success) {
        return { rows: parsed.output.result.map(result => result.results) };
    }
    const messages = parsed.success ? parsed.output.errors.map(error => error.message).join('; ') : 'unexpected response';
    const failure = new Error(`D1 query failed (HTTP ${String(response.status)}): ${messages}`);
    if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= HTTP_SERVER_ERROR) {
        return { retry: failure, waitMs: retryAfterMs(response.headers.get('Retry-After')) };
    }
    throw failure;
}

/**
 * Run statements in order, as few requests as {@link D1_REQUEST.STATEMENTS_PER_BATCH} allows
 * @param client - D1 client
 * @param statements - Statements, idempotent as for {@link D1Client}
 */
export async function runStatements(client: D1Client, statements: readonly D1Statement[]): Promise<void> {
    for (let start = 0; start < statements.length; start += D1_REQUEST.STATEMENTS_PER_BATCH) {
        await client.batch(statements.slice(start, start + D1_REQUEST.STATEMENTS_PER_BATCH));
    }
}

/**
 * Create a client for one D1 database
 * @param options - Account, database, API token
 * @returns The client; permanent failures and SQL errors reject with the API's message, transient ones after the last try
 */
export function createD1Client(options: D1ClientOptions): D1Client {
    const url = `${API_BASE}/accounts/${encodeURIComponent(options.accountId)}/d1/database/${encodeURIComponent(options.databaseId)}/query`;
    const send = options.fetch ?? fetch;
    const sleep = options.sleep ?? (async (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); }));
    const random = options.random ?? Math.random;

    async function post(payload: unknown): Promise<Rows[]> {
        const request = { url, token: options.token, body: JSON.stringify(payload) };
        for (let attempt = 1; ; attempt++) {
            const outcome = await attemptOnce(send, request);
            if ('rows' in outcome) { return outcome.rows; }
            if (attempt >= D1_REQUEST.MAX_ATTEMPTS) {
                throw new Error(`${outcome.retry.message} (gave up after ${String(attempt)} tries)`, { cause: outcome.retry });
            }
            // Exponential backoff with full jitter, unless the server named a wait
            const ceiling = Math.min(D1_REQUEST.RETRY_BASE_MS * 2 ** (attempt - 1), D1_REQUEST.RETRY_MAX_MS);
            await sleep(outcome.waitMs ?? random() * ceiling);
        }
    }

    return {
        async query(sql, parameters = []) {
            const rows = await post({ sql, params: parameters });
            return rows.flat();
        },
        async batch(statements) {
            if (statements.length === 0) { return; }
            await post({ batch: statements.map(statement => ({ sql: statement.sql, params: statement.parameters ?? [] })) });
        },
    };
}

