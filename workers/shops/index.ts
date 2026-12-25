/**
 * shops — Cloudflare Worker
 *
 * Proxies the map server's shop list (`data.json`) with CORS headers, since
 * browsers cannot read it directly. Conditional requests are passed through:
 * the response keeps the upstream `ETag`/`Last-Modified`, so a browser refresh
 * of unchanged data is a 304 instead of a full download.
 *
 * Caching: `Cache-Control: public, max-age=0, s-maxage=<n>`. Browsers
 * revalidate every refresh; Workers Caching (`[cache]` in wrangler.toml)
 * answers the polls of every open tab from Cloudflare's edge for the rest of
 * the isolate copy's {@link UPSTREAM_CACHE_MS}, without running the Worker or
 * asking upstream. The edge evaluates the browser's `If-None-Match` itself and
 * answers 304 while the cached copy's ETag matches (checked in production,
 * ADR-040); this Worker's own 304s answer the edge's revalidations once the
 * copy expires. `s-maxage` also turns off serving stale copies on errors,
 * so a failing upstream still reaches the app as a 502.
 *
 * The map server's list only holds player shops. The admin shops (spawn
 * villagers etc.) are added from the community mapper (`ADMIN_SHOPS_URL`, see
 * admin-shops.ts): fetched once a week and kept in KV, and a mapper outage never
 * affects the player shops. Shops the game mod reported (reported-shops.ts,
 * ADR-048) are merged into them, read from the same KV at most once a minute.
 * When admin shops are merged in, the response carries its own content-hash `ETag`.
 *
 * Configure the upstreams in wrangler.toml.
 * Deploy: `cd workers/shops && npx wrangler deploy`
 */

import { error, matchesEtag, sha1Hex } from '../shared/http.js';
import { ANY_PATH, createRouter } from '../shared/router.js';
import { type AdminShops, getAdminShops, mergeAdminShops, resetAdminShops } from './admin-shops.js';
import type { KvStore } from './kv-store.js';
import { getReportedShops, mergeReportedShops, resetReportedShops, type StoredReportedShop } from './reported-shops.js';

export interface Env {
    /** URL of the map server's shop list, e.g. `https://example.com/shops/data.json` */
    SHOPS_UPSTREAM_URL: string;
    /** URL of the mapper API listing all shops (`…/api/v2/fetch/all`); admin shops are skipped when unset */
    ADMIN_SHOPS_URL?: string;
    /** KV namespace keeping the admin shops between Worker restarts, and the shops the game mod reported; optional */
    ADMIN_SHOPS_KV?: KvStore;
}

const ALLOWED_METHODS = 'GET, HEAD, OPTIONS';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Expose-Headers': 'ETag, Last-Modified',
};

/** How long one upstream response is reused (in the isolate and at the edge) before asking upstream again */
const UPSTREAM_CACHE_MS = 15_000;

const MS_PER_SECOND = 1000;

/** Upstream headers forwarded to the client */
const VALIDATOR_HEADERS = ['etag', 'last-modified'] as const;

interface CachedResponse {
    /** Body served to clients: upstream shops plus admin shops */
    readonly body: string;
    /** Validators served to clients */
    readonly validators: Readonly<Record<string, string>>;
    readonly fetchedAt: number;
    /** Raw upstream body and validators, kept to revalidate upstream and to re-merge */
    readonly upstreamBody: string;
    readonly upstreamValidators: Readonly<Record<string, string>>;
    readonly admin: AdminShops | undefined;
}

let cached: CachedResponse | undefined;

/** The last merge of the mapper's and the reported admin shops, reused while neither changed */
let combined: { readonly mapper: AdminShops | undefined; readonly reported: readonly StoredReportedShop[]; readonly value: AdminShops } | undefined;

/**
 * The admin shops to serve: the mapper's with the reported ones merged in
 * @param mapper - The mapper's admin shops, if any
 * @param reported - Shops reported from the game
 * @returns Admin shops; the same object while its inputs are the same, so callers can compare by identity
 */
function combineAdminShops(mapper: AdminShops | undefined, reported: readonly StoredReportedShop[]): AdminShops | undefined {
    if (reported.length === 0) { return mapper; }
    if (combined !== undefined && combined.mapper === mapper && combined.reported === reported) { return combined.value; }
    const shops = mergeReportedShops(mapper?.shops ?? [], reported);
    const value = { shops, json: JSON.stringify(shops) };
    combined = { mapper, reported, value };
    return value;
}

/**
 * Cache-Control of a shop list: the edge keeps it only for what is left of
 * the isolate copy's lifetime, so no copy is ever older than {@link UPSTREAM_CACHE_MS}
 * @param shops - The isolate copy being served
 * @returns Cache-Control header value
 */
function cacheControl(shops: CachedResponse): string {
    const remainingMs = UPSTREAM_CACHE_MS - (Date.now() - shops.fetchedAt);
    return `public, max-age=0, s-maxage=${String(Math.max(0, Math.ceil(remainingMs / MS_PER_SECOND)))}`;
}

function responseHeaders(shops: CachedResponse): Headers {
    return new Headers({
        ...CORS_HEADERS,
        ...shops.validators,
        'Content-Type': 'application/json',
        'Cache-Control': cacheControl(shops),
    });
}

/**
 * Entity tag derived from the content, for responses that no upstream validator describes.
 * @param body - Response body
 * @returns A strong entity tag
 */
async function contentTag(body: string): Promise<string> {
    return `"${await sha1Hex(body)}"`;
}

async function fetchUpstream(env: Env): Promise<CachedResponse> {
    const etag = cached?.upstreamValidators['etag'];
    const [upstream, mapperAdmin, reported] = await Promise.all([
        fetch(env.SHOPS_UPSTREAM_URL, etag ? { headers: { 'If-None-Match': etag } } : {}),
        getAdminShops({ url: env.ADMIN_SHOPS_URL, kv: env.ADMIN_SHOPS_KV }),
        getReportedShops(env.ADMIN_SHOPS_KV),
    ]);
    const admin = combineAdminShops(mapperAdmin, reported);
    if (upstream.status === 304 && cached) {
        return admin === cached.admin
            ? { ...cached, fetchedAt: Date.now() }
            : build(cached.upstreamBody, cached.upstreamValidators, admin);
    }
    if (!upstream.ok) {
        throw new Error(`Upstream returned ${String(upstream.status)}`);
    }
    const validators = Object.fromEntries(VALIDATOR_HEADERS
        .map(name => [name, upstream.headers.get(name)] as const)
        .filter((pair): pair is readonly [typeof pair[0], string] => pair[1] !== null));
    return build(await upstream.text(), validators, admin);
}

async function build(
    upstreamBody: string,
    upstreamValidators: Readonly<Record<string, string>>,
    admin: AdminShops | undefined
): Promise<CachedResponse> {
    const body = admin ? mergeAdminShops(upstreamBody, admin) : upstreamBody;
    // The upstream's own validator and the admin shops describe the merged body: hashing its 2 MB would cost CPU
    const upstreamTag = upstreamValidators['etag'] ?? upstreamValidators['last-modified'] ?? upstreamBody;
    const validators = body === upstreamBody ? upstreamValidators : { etag: await contentTag(`${upstreamTag}\n${admin?.json ?? ''}`) };
    return { fetchedAt: Date.now(), body, validators, upstreamBody, upstreamValidators, admin };
}

/**
 * Get the shop list, reusing a fresh cached copy. A request never awaits a
 * promise another request started: the runtime drops a promise whose request
 * ended, and every request waiting on it would fail (ADR-040). Only the
 * finished copy is shared.
 * @param env - Worker configuration
 * @returns Latest shop list and its validators
 */
async function getShops(env: Env): Promise<CachedResponse> {
    if (cached && Date.now() - cached.fetchedAt < UPSTREAM_CACHE_MS) {
        return cached;
    }
    const response = await fetchUpstream(env);
    if (!cached || cached.fetchedAt <= response.fetchedAt) { cached = response; }
    return response;
}

/**
 * Whether the client's cached copy is still current. If-None-Match decides
 * when the request has it, else If-Modified-Since.
 * @param request - Incoming request
 * @param validators - Validators of the latest upstream response
 * @returns True when the client can reuse its copy
 */
function isNotModified(request: Request, validators: Readonly<Record<string, string>>): boolean {
    if (request.headers.has('If-None-Match')) {
        const etag = validators['etag'];
        return etag !== undefined && matchesEtag(request, etag);
    }
    const ifModifiedSince = request.headers.get('If-Modified-Since');
    return ifModifiedSince !== null && validators['last-modified'] === ifModifiedSince;
}

/** Forget the cached upstream response (tests only) */
export function resetCache(): void {
    cached = undefined;
    combined = undefined;
    resetAdminShops();
    resetReportedShops();
}

/**
 * Answer a GET or HEAD request with the shop list
 * @param request - Request
 * @param env - Worker configuration
 * @returns The list, 304 for a current copy, or 502 when upstream fails
 */
async function serveShops(request: Request, env: Env): Promise<Response> {
    try {
        const shops = await getShops(env);
        const headers = responseHeaders(shops);
        if (isNotModified(request, shops.validators)) {
            return new Response(undefined, { status: 304, headers });
        }
        // A HEAD response has the headers of the GET response but no body
        return new Response(request.method === 'HEAD' ? undefined : shops.body, { status: 200, headers });
    } catch (error_) {
        return error(502, error_ instanceof Error ? error_.message : 'Upstream request failed', CORS_HEADERS);
    }
}

/** Every path is the shop list */
const route = createRouter<Env>([
    { method: 'OPTIONS', path: ANY_PATH, handle: () => new Response(undefined, { status: 204, headers: CORS_HEADERS }) },
    { method: 'GET', path: ANY_PATH, handle: serveShops },
    { method: 'HEAD', path: ANY_PATH, handle: serveShops },
], {
    notFound: () => error(404, 'Not found', CORS_HEADERS),
    methodNotAllowed: () => new Response(undefined, { status: 405, headers: { ...CORS_HEADERS, Allow: ALLOWED_METHODS } }),
});

export default {
    fetch(request: Request, env: Env): Promise<Response> {
        return route(request, env);
    },
};
