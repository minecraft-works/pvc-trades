/**
 * players — Cloudflare Worker
 *
 * Proxies the live player list of the map server and reshapes it into the
 * format the app validates with `PlayersDataSchema` (src/map/player-schema.ts).
 * The map server sends no CORS headers, so browsers cannot read it directly.
 *
 * Routes (ADR-027):
 * - `GET /stream`: Server-Sent Events (stream.ts). A `players` event (full snapshot, with
 *   an `id`) whenever the list changes, a `ping` event when idle, and the
 *   stream ends after `STREAM_MAX_MS`; the browser reconnects. Never
 *   cached (`no-store`).
 * - `GET` anything else: the player list as JSON. Workers Caching (`[cache]`
 *   in wrangler.toml) keeps it at the edge for {@link JSON_CACHE_CONTROL}'s
 *   second, so polls from every data centre share one Worker run.
 * All streams and requests of an isolate share one upstream request per
 * second, which asks Cloudflare to keep the answer for a second
 * (`UPSTREAM_CF` in upstream.ts) so that isolates in one data centre can share it.
 *
 * Configure the upstream in wrangler.toml (`PLAYERS_UPSTREAM_URL`).
 * Deploy: `cd workers/players && npx wrangler deploy`
 */

import { ANY_PATH, createRouter } from '../shared/router.js';
import { streamPlayers } from './stream.js';
import { getSnapshot, type WorkerContext } from './upstream.js';

export interface Env {
    /** URL of the map server's player list, e.g. `https://example.com/maps/tiles/players.json` */
    PLAYERS_UPSTREAM_URL: string;
}

const ALLOWED_METHODS = 'GET, HEAD, OPTIONS';

/** Any origin may read the public player list */
const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    // EventSource sends it when it reconnects
    'Access-Control-Allow-Headers': 'Last-Event-ID',
    'Cache-Control': 'no-store',
};

/**
 * The JSON list: browsers always ask again, the edge (Workers Caching) answers
 * repeats for a second. `s-maxage` also stops the edge serving a stale list
 * when upstream fails.
 */
const JSON_CACHE_CONTROL = 'public, max-age=0, s-maxage=1';

function json(body: unknown, status = 200, method = 'GET'): Response {
    const headers = { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? JSON_CACHE_CONTROL : CORS_HEADERS['Cache-Control'] };
    // A HEAD response has the headers of the GET response but no body
    if (method === 'HEAD') {
        return new Response(undefined, { status, headers });
    }
    return Response.json(body, { status, headers });
}

/**
 * Answer a GET or HEAD of the player list
 * @param request - The request
 * @param env - Worker bindings
 * @param context - Keeps the upstream request alive when its client goes away
 * @returns The list, or 502 when upstream fails
 */
async function listPlayers(request: Request, env: Env, context: WorkerContext | undefined): Promise<Response> {
    try {
        const { players } = await getSnapshot(env.PLAYERS_UPSTREAM_URL, context);
        return json({ players }, 200, request.method);
    } catch (error) {
        return json({ error: error instanceof Error ? error.message : 'Upstream request failed' }, 502, request.method);
    }
}

/** A request with its Worker bindings and execution context */
interface Invocation {
    readonly env: Env;
    readonly context: WorkerContext | undefined;
}

const stream = (request: Request, { env, context }: Invocation) => streamPlayers(request, { url: env.PLAYERS_UPSTREAM_URL, cors: CORS_HEADERS, context });
const list = (request: Request, { env, context }: Invocation) => listPlayers(request, env, context);

/** `/stream` streams, any other path is the list */
const route = createRouter<Invocation>([
    { method: 'OPTIONS', path: ANY_PATH, handle: () => new Response(undefined, { status: 204, headers: CORS_HEADERS }) },
    { method: 'GET', path: '/stream', handle: stream },
    { method: 'HEAD', path: '/stream', handle: stream },
    { method: 'GET', path: ANY_PATH, handle: list },
    { method: 'HEAD', path: ANY_PATH, handle: list },
], {
    notFound: () => json({ error: 'Not found' }, 404),
    methodNotAllowed: () => new Response(undefined, { status: 405, headers: { ...CORS_HEADERS, Allow: ALLOWED_METHODS } }),
});

export default {
    /**
     * Answer a request
     * @param request - The request
     * @param env - Worker bindings
     * @param context - Execution context (absent in the dev server)
     * @returns Response
     */
    fetch(request: Request, env: Env, context?: WorkerContext): Promise<Response> {
        return route(request, { env, context });
    },
};
