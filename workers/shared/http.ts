/**
 * HTTP plumbing the Workers share (ADR-055): CORS for an allowlist of
 * origins, JSON and error answers, entity tags with conditional requests,
 * and reading a request body with a size cap. Wrangler bundles it into each
 * Worker that imports it.
 *
 * @module workers/shared/http
 */

/** Response headers by name */
export type HeaderRecord = Readonly<Record<string, string>>;

/** What a body read came to: its text, or 413 when it is larger than allowed */
export type BodyRead = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly status: 413 };

/**
 * The request's origin, when it is on the allowlist
 * @param request - Request
 * @param allowList - Comma-separated origins, e.g. the Worker's `ALLOWED_ORIGINS`
 * @returns The origin, or undefined for none or one not allowed
 */
export function allowedOrigin(request: Request, allowList: string): string | undefined {
    const origin = request.headers.get('Origin');
    if (origin === null) { return undefined; }
    return allowList.split(',').map(entry => entry.trim()).includes(origin) ? origin : undefined;
}

/**
 * CORS headers for an allowlisted origin: answers always vary on Origin, and
 * echo it (with `extra`) only when it is allowed
 * @param origin - The allowed origin, or undefined
 * @param extra - Further headers for an allowed origin (methods, exposed headers)
 * @returns Headers to add to an answer
 */
export function corsHeaders(origin: string | undefined, extra: HeaderRecord = {}): Record<string, string> {
    return origin === undefined ? { Vary: 'Origin' } : { 'Vary': 'Origin', 'Access-Control-Allow-Origin': origin, ...extra };
}

/**
 * A JSON answer
 * @param body - Body, serialised as JSON
 * @param init - Status and headers
 * @param init.status - HTTP status, 200 by default
 * @param init.headers - Headers
 * @returns Response
 */
export function json(body: unknown, init: { readonly status?: number; readonly headers?: HeaderRecord } = {}): Response {
    return Response.json(body, { status: init.status ?? 200, headers: init.headers ?? {} });
}

/**
 * An error answer, `{ "error": message }`, that no cache keeps
 * @param status - HTTP status
 * @param message - What went wrong
 * @param headers - Further headers (CORS)
 * @returns Response
 */
export function error(status: number, message: string, headers: HeaderRecord = {}): Response {
    return json({ error: message }, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
}

/**
 * An entity tag without its weak prefix: If-None-Match compares weakly, and
 * Cloudflare weakens tags (`W/"…"`) when it compresses an answer
 * @param tag - Entity tag
 * @returns The opaque tag
 */
function opaqueTag(tag: string): string {
    return tag.trim().replace(/^W\//u, '');
}

/**
 * Whether the request's If-None-Match names the entity tag (weak comparison)
 * @param request - Request
 * @param etag - Current entity tag
 * @returns False without If-None-Match
 */
export function matchesEtag(request: Request, etag: string): boolean {
    const header = request.headers.get('If-None-Match');
    if (header === null) { return false; }
    return header.split(',').some(tag => opaqueTag(tag) === opaqueTag(etag));
}

/**
 * An answer with headers added, or 304 with its headers when it has an entity
 * tag the request's If-None-Match names
 * @param request - Request
 * @param response - Answer, as stored in the edge cache
 * @param headers - Headers to add (CORS)
 * @returns Response to send
 */
export function conditional(request: Request, response: Response, headers: HeaderRecord = {}): Response {
    const merged = new Headers(response.headers);
    for (const [name, value] of Object.entries(headers)) { merged.set(name, value); }
    const etag = response.headers.get('ETag');
    if (etag !== null && matchesEtag(request, etag)) {
        return new Response(undefined, { status: 304, headers: merged });
    }
    return new Response(response.body, { status: response.status, headers: merged });
}

/**
 * The SHA-1 of a text, for entity tags
 * @param text - Text, hashed as UTF-8
 * @returns Lowercase hex digest
 */
export async function sha1Hex(text: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
    return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether the request's Content-Length already says its body is too large
 * @param request - Request
 * @param maxBytes - Largest body
 * @returns True above the cap
 */
export function isDeclaredTooLarge(request: Request, maxBytes: number): boolean {
    return Number(request.headers.get('Content-Length') ?? 0) > maxBytes;
}

/**
 * Read a request body as text, giving up as soon as it is larger than the cap:
 * Content-Length can be missing or wrong, so the bytes are counted
 * @param request - Request
 * @param maxBytes - Largest body
 * @returns The text ('' without a body), or 413
 */
export async function readBody(request: Request, maxBytes: number): Promise<BodyRead> {
    if (isDeclaredTooLarge(request, maxBytes)) { return { ok: false, status: 413 }; }
    const reader = request.body?.getReader();
    if (!reader) { return { ok: true, text: '' }; }
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { return { ok: true, text: text + decoder.decode() }; }
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel();
            return { ok: false, status: 413 };
        }
        text += decoder.decode(value, { stream: true });
    }
}
