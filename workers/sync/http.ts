/**
 * The sync Worker's own HTTP helpers, on top of workers/shared/http.ts
 * (ADR-055): every answer is `Cache-Control: no-store` (answers belong to
 * one device), bodies are JSON read with a size cap, tokens come in
 * `Authorization: Bearer`, and requests to the Durable Objects get an
 * internal URL. Errors are workers/shared's `error()`.
 *
 * @module workers/sync/http
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { json, readBody } from '../shared/http.js';

/** Nothing the sync Worker answers may be cached: answers belong to one device */
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * A JSON answer that no cache keeps
 * @param status - HTTP status
 * @param body - Body, serialised as JSON
 * @returns Response
 */
export function jsonResponse(status: number, body: unknown): Response {
    return json(body, { status, headers: NO_STORE });
}

/**
 * An answer without a body that no cache keeps
 * @param status - HTTP status
 * @returns Response
 */
export function emptyResponse(status: number): Response {
    return new Response(undefined, { status, headers: NO_STORE });
}

/**
 * Read a JSON body, giving up as soon as it is larger than the limit (Content-Length can be missing or wrong)
 * @param request - Request
 * @param maxBytes - Largest body; the message limit by default
 * @returns The parsed body, or undefined when it is missing, too large or not JSON
 */
export async function readJson(request: Request, maxBytes: number = SYNC_LIMITS.MAX_MESSAGE_BYTES): Promise<{ readonly value: unknown } | undefined> {
    const body = await readBody(request, maxBytes);
    if (!body.ok) { return undefined; }
    try {
        return { value: JSON.parse(body.text) as unknown };
    } catch {
        return undefined;
    }
}

/**
 * The token of `Authorization: Bearer <token>`
 * @param request - Request
 * @returns Token, or undefined without one
 */
export function bearerToken(request: Request): string | undefined {
    const header = request.headers.get('Authorization') ?? '';
    return header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined;
}

/**
 * A request to a Durable Object (its URL only routes inside the object)
 * @param path - Path, e.g. `/devices`
 * @param init - Method, headers and body
 * @returns Request
 */
export function internalRequest(path: string, init: RequestInit = {}): Request {
    return new Request(`https://sync.internal${path}`, init);
}
