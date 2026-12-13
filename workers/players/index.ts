/**
 * players — Cloudflare Worker
 *
 * Proxies the live player list of the map server and reshapes it into the
 * format the app validates with `PlayersDataSchema` (src/map/player-schema.ts).
 * The map server sends no CORS headers, so browsers cannot read it directly.
 *
 * Routes (ADR-027):
 * - `GET /stream`: Server-Sent Events. A `players` event (full snapshot, with
 *   an `id`) whenever the list changes, a `ping` event when idle, and the
 *   stream ends after {@link STREAM_MAX_MS}; the browser reconnects. Never
 *   cached (`no-store`).
 * - `GET` anything else: the player list as JSON. Workers Caching (`[cache]`
 *   in wrangler.toml) keeps it at the edge for {@link JSON_CACHE_CONTROL}'s
 *   second, so polls from every data centre share one Worker run.
 * All streams and requests of an isolate share one upstream request per
 * second, which asks Cloudflare to keep the answer for a second
 * ({@link UPSTREAM_CF}) so that isolates in one data centre can share it.
 *
 * Configure the upstream in wrangler.toml (`PLAYERS_UPSTREAM_URL`).
 * Deploy: `cd workers/players && npx wrangler deploy`
 */

import { ANY_PATH, createRouter } from '../shared/router.js';

export interface Env {
    /** URL of the map server's player list, e.g. `https://example.com/maps/tiles/players.json` */
    PLAYERS_UPSTREAM_URL: string;
}

const ALLOWED_METHODS = 'GET, HEAD, OPTIONS';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    // EventSource sends it when it reconnects
    'Access-Control-Allow-Headers': 'Last-Event-ID',
    'Cache-Control': 'no-store',
};

const STREAM_HEADERS = {
    ...CORS_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    // no-transform: proxies must not compress or buffer the stream
    'Cache-Control': 'no-store, no-transform',
};

/**
 * The JSON list: browsers always ask again, the edge (Workers Caching) answers
 * repeats for a second. `s-maxage` also stops the edge serving a stale list
 * when upstream fails.
 */
const JSON_CACHE_CONTROL = 'public, max-age=0, s-maxage=1';

/**
 * Cloudflare cache settings of the upstream request: keep a successful answer
 * for a second, so the isolates of a data centre share one map server request.
 * Errors are not kept. Cloudflare may ignore these for a map server on
 * another Cloudflare zone; the isolate cache below limits requests either way.
 */
const UPSTREAM_CF = { cacheEverything: true, cacheTtlByStatus: { '200-299': 1, '300-599': -1 } } as const;

/** `RequestInit` with the Workers-only `cf` options used here */
interface CfRequestInit extends RequestInit {
    cf?: typeof UPSTREAM_CF;
}

/** Time between upstream checks of a stream */
export const STREAM_TICK_MS = 1000;
/** A stream that sent nothing for this long sends a `ping` event */
export const STREAM_PING_MS = 10_000;
/**
 * A stream ends after this long and the browser reconnects. Keeps one request
 * within the Free plan's 50 subrequests (one upstream check per tick at most).
 */
export const STREAM_MAX_MS = 30_000;
/** A stream ends after this many upstream failures in a row */
export const STREAM_MAX_FAILURES = 5;
/** Reconnect delay the stream asks the browser for */
const STREAM_RETRY_MS = 1000;

/** Longest player name or UUID kept (Minecraft names are at most 16 characters) */
const MAX_TEXT_LENGTH = 64;

/** Coordinates beyond the world border limit (±30 million blocks) are bogus */
const MAX_COORDINATE = 30_000_000;

/** Overworld, nether and end in the spellings map servers use: `world`, `world_nether`, `minecraft:the_end`, … */
const KNOWN_WORLD = /^(?:(?:minecraft[:_])?(?:world_)?(?:overworld|the_nether|nether|the_end|end)|world)$/i;

/**
 * How long one upstream response is reused in the isolate. Every stream checks
 * every second, so without this each check would hit the map server.
 */
const UPSTREAM_CACHE_MS = 1000;

/**
 * An upstream request fails after this long, so a hanging map server can't
 * block the requests and streams that share it
 */
export const UPSTREAM_TIMEOUT_MS = 3000;

interface UpstreamPlayer {
    uuid: string;
    name: string;
    world: string;
    x: number;
    y: number;
    z: number;
    yaw?: number;
}

type AppPlayer = ReturnType<typeof toAppPlayer>;

/** One upstream response, serialised once for every stream */
interface Snapshot {
    players: AppPlayer[];
    /** `players` as JSON, to tell whether anything changed */
    playersJson: string;
    /** Data of the `players` event: `{"players":[…],"t":<fetch time>}` */
    data: string;
    /** Event id; stays the same while the players don't change */
    id: string;
    /** When the upstream request started, in ms */
    fetchedAt: number;
}

let cached: Snapshot | undefined;
/** The upstream request in flight, shared by all requests and streams of the isolate */
let inFlight: { promise: Promise<Snapshot>; startedAt: number } | undefined;

/** The bit of the Workers `ExecutionContext` used here */
interface WorkerContext {
    /** Keep the invocation alive until the promise settles, even if its client went away */
    waitUntil: (promise: Promise<unknown>) => void;
}

function isBoundedText(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH;
}

function isCoordinate(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;
}

function isUpstreamPlayer(value: unknown): value is UpstreamPlayer {
    if (typeof value !== 'object' || value === null) { return false; }
    const p: Partial<Record<keyof UpstreamPlayer, unknown>> = value;
    return isBoundedText(p.uuid)
        && isBoundedText(p.name)
        && typeof p.world === 'string'
        && KNOWN_WORLD.test(p.world)
        && isCoordinate(p.x)
        && isCoordinate(p.y)
        && isCoordinate(p.z)
        && (p.yaw === undefined || (typeof p.yaw === 'number' && Number.isFinite(p.yaw)));
}

function toAppPlayer(player: UpstreamPlayer) {
    return {
        uuid: player.uuid,
        name: player.name,
        world: player.world,
        // The app treats the nether as the "foreign" world
        foreign: player.world.toLowerCase().includes('nether'),
        position: { x: player.x, y: player.y, z: player.z },
        rotation: { pitch: 0, yaw: player.yaw ?? 0, roll: 0 },
    };
}

function json(body: unknown, status = 200, method = 'GET'): Response {
    const headers = { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? JSON_CACHE_CONTROL : CORS_HEADERS['Cache-Control'] };
    // A HEAD response has the headers of the GET response but no body
    if (method === 'HEAD') {
        return new Response(undefined, { status, headers });
    }
    return Response.json(body, { status, headers });
}

async function fetchUpstreamPlayers(url: string, signal: AbortSignal): Promise<AppPlayer[]> {
    const init: CfRequestInit = { signal, cf: UPSTREAM_CF };
    const upstream = await fetch(url, init);
    if (!upstream.ok) {
        throw new Error(`Upstream returned ${String(upstream.status)}`);
    }
    const data: unknown = await upstream.json();
    const list: unknown = typeof data === 'object' && data !== null && 'players' in data ? data.players : undefined;
    if (!Array.isArray(list)) {
        throw new TypeError('Upstream returned an unexpected format');
    }
    return list.filter((p): p is UpstreamPlayer => isUpstreamPlayer(p)).map(p => toAppPlayer(p));
}

function toSnapshot(players: AppPlayer[], fetchedAt: number): Snapshot {
    const playersJson = JSON.stringify(players);
    const id = cached?.playersJson === playersJson ? cached.id : String(fetchedAt);
    return { players, playersJson, id, fetchedAt, data: `{"players":${playersJson},"t":${String(fetchedAt)}}` };
}

/**
 * Fetch the upstream players, failing after {@link UPSTREAM_TIMEOUT_MS} even
 * if the request ignores its abort signal
 * @param url - Upstream player list URL
 * @returns Players in the app's format
 */
async function fetchWithTimeout(url: string): Promise<AppPlayer[]> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            const error = new Error('Upstream timed out');
            controller.abort(error);
            reject(error);
        }, UPSTREAM_TIMEOUT_MS);
    });
    try {
        return await Promise.race([fetchUpstreamPlayers(url, controller.signal), timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Get players, reusing a fresh cached response and sharing concurrent upstream requests.
 * Freshness counts from the start of the upstream request, so a stream that
 * checks every second gets a new response every second. A shared request
 * older than {@link UPSTREAM_TIMEOUT_MS} is abandoned: the invocation that
 * started it may have been cancelled, and then it never settles.
 * @param url - Upstream player list URL
 * @param context - Keeps the upstream request alive when its client goes away
 * @returns Players in the app's format, serialised
 */
async function getSnapshot(url: string, context: WorkerContext | undefined): Promise<Snapshot> {
    const now = Date.now();
    if (cached && now - cached.fetchedAt < UPSTREAM_CACHE_MS) {
        return cached;
    }
    if (inFlight && now - inFlight.startedAt <= UPSTREAM_TIMEOUT_MS) {
        return inFlight.promise;
    }
    const request = {
        startedAt: now,
        promise: fetchWithTimeout(url)
            .then((players) => {
                // An abandoned request that settles late must not replace newer players
                if (!cached || cached.fetchedAt <= now) { cached = toSnapshot(players, now); }
                return cached;
            })
            .finally(() => {
                if (inFlight === request) { inFlight = undefined; }
            }),
    };
    inFlight = request;
    // Settles (or fails) on its own; keep it running for the others sharing it
    context?.waitUntil(request.promise.catch(() => {
        // The callers get the error
    }));
    return request.promise;
}

/** Forget the cached upstream response (tests only) */
export function resetCache(): void {
    cached = undefined;
    inFlight = undefined;
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => { setTimeout(resolve, ms); });
}

async function trySnapshot(url: string, context: WorkerContext | undefined): Promise<Snapshot | undefined> {
    try {
        return await getSnapshot(url, context);
    } catch {
        return undefined;
    }
}

/** What a stream knows about its client */
interface StreamClient {
    /** Id of the snapshot the client already has, if any */
    lastEventId: string | undefined;
    /** Aborts when the client disconnects (`enable_request_signal`, compatibility date 2026-11-17) */
    signal: AbortSignal;
}

/**
 * Write events to a stream until it is {@link STREAM_MAX_MS} old, upstream
 * failed {@link STREAM_MAX_FAILURES} times in a row, or the client is gone
 * (its request's signal aborts, or the response body is cancelled, so writes fail).
 * @param writer - Writes to the response body
 * @param url - Upstream player list URL
 * @param client - The client's last event id and disconnect signal
 * @param context - Keeps upstream requests alive when the client goes away
 */
async function pumpStream(
    writer: WritableStreamDefaultWriter<Uint8Array>,
    url: string,
    client: StreamClient,
    context: WorkerContext | undefined,
): Promise<void> {
    const encoder = new TextEncoder();
    const send = (text: string) => writer.write(encoder.encode(text));
    const startedAt = Date.now();
    let sentId = client.lastEventId;
    let sentPlayersJson: string | undefined;
    let lastSentAt = Number.NEGATIVE_INFINITY;
    let failures = 0;
    // desiredSize is null once the response body was cancelled
    const isOpen = () => !client.signal.aborted && writer.desiredSize !== null;
    try {
        await send(`retry: ${String(STREAM_RETRY_MS)}\n\n`);
        while (failures < STREAM_MAX_FAILURES && Date.now() - startedAt < STREAM_MAX_MS && isOpen()) {
            const snapshot = await trySnapshot(url, context);
            failures = snapshot ? 0 : failures + 1;
            if (snapshot && snapshot.id !== sentId && snapshot.playersJson !== sentPlayersJson) {
                lastSentAt = Date.now();
                sentId = snapshot.id;
                sentPlayersJson = snapshot.playersJson;
                await send(`id: ${snapshot.id}\nevent: players\ndata: ${snapshot.data}\n\n`);
            }
            // A named event rather than a comment: EventSource hides comments, and the client watches for liveness
            if (Date.now() - lastSentAt >= STREAM_PING_MS) {
                lastSentAt = Date.now();
                await send(`event: ping\ndata: ${String(lastSentAt)}\n\n`);
            }
            await sleep(STREAM_TICK_MS);
        }
        await writer.close();
    } catch {
        // The client went away
    }
}

/**
 * Answer `/stream`: Server-Sent Events with the players
 * @param request - The request (its `Last-Event-ID` skips a snapshot the client has)
 * @param env - Worker bindings
 * @param context - Keeps the stream's work alive until it ends (at most {@link STREAM_MAX_MS})
 * @returns Streaming response
 */
function streamPlayers(request: Request, env: Env, context: WorkerContext | undefined): Response {
    if (request.method === 'HEAD') {
        return new Response(undefined, { headers: STREAM_HEADERS });
    }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const client = { lastEventId: request.headers.get('Last-Event-ID') ?? undefined, signal: request.signal };
    const pump = pumpStream(writable.getWriter(), env.PLAYERS_UPSTREAM_URL, client, context);
    // Ends by itself: on its time limit, or at the next tick after the client went away
    context?.waitUntil(pump);
    return new Response(readable, { headers: STREAM_HEADERS });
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

const stream = (request: Request, { env, context }: Invocation) => streamPlayers(request, env, context);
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
