/**
 * Small HTTP helpers of the sync Worker and its Durable Objects.
 *
 * @module workers/sync/http
 */

import { SYNC_LIMITS } from '../../src/sync/sync-protocol.js';

/** Nothing the sync Worker answers may be cached: answers belong to one device */
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * A JSON answer
 * @param status - HTTP status
 * @param body - Body, serialised as JSON
 * @returns Response
 */
export function jsonResponse(status: number, body: unknown): Response {
    return Response.json(body, { status, headers: NO_STORE });
}

/**
 * An answer without a body
 * @param status - HTTP status
 * @returns Response
 */
export function emptyResponse(status: number): Response {
    return new Response(undefined, { status, headers: NO_STORE });
}

/**
 * An error answer: `{ "error": code }`
 * @param status - HTTP status
 * @param code - What went wrong
 * @returns Response
 */
export function errorResponse(status: number, code: string): Response {
    return jsonResponse(status, { error: code });
}

/**
 * Read a JSON body, giving up as soon as it is larger than the limit (Content-Length can be missing or wrong)
 * @param request - Request
 * @param maxBytes - Largest body
 * @returns The parsed body, or undefined when it is too large or not JSON
 */
export async function readJson(request: Request, maxBytes: number = SYNC_LIMITS.MAX_MESSAGE_BYTES): Promise<{ readonly value: unknown } | undefined> {
    const reader = request.body?.getReader();
    if (!reader) { return undefined; }
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { break; }
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel();
            return undefined;
        }
        text += decoder.decode(value, { stream: true });
    }
    try {
        return { value: JSON.parse(text + decoder.decode()) as unknown };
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
