/**
 * players — Cloudflare Worker
 *
 * Proxies the live player list of the map server and reshapes it into the
 * format the app validates with `PlayersDataSchema` (src/types.ts).
 * The map server sends no CORS headers, so browsers cannot read it directly.
 *
 * Configure the upstream in wrangler.toml (`PLAYERS_UPSTREAM_URL`).
 * Deploy: `cd workers/players && npx wrangler deploy`
 */

export interface Env {
    /** URL of the map server's player list, e.g. `https://example.com/maps/tiles/players.json` */
    PLAYERS_UPSTREAM_URL: string;
}

const ALLOWED_METHODS = 'GET, HEAD, OPTIONS';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Cache-Control': 'no-store',
};

/** Longest player name or UUID kept (Minecraft names are at most 16 characters) */
const MAX_TEXT_LENGTH = 64;

/** Coordinates beyond the world border limit (±30 million blocks) are bogus */
const MAX_COORDINATE = 30_000_000;

/** Overworld, nether and end in the spellings map servers use: `world`, `world_nether`, `minecraft:the_end`, … */
const KNOWN_WORLD = /^(?:(?:minecraft[:_])?(?:world_)?(?:overworld|the_nether|nether|the_end|end)|world)$/i;

/**
 * How long one upstream response is reused. Every navigating client polls
 * frequently, so without this each poll would hit the map server.
 */
const UPSTREAM_CACHE_MS = 1000;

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

let cached: { players: AppPlayer[]; fetchedAt: number } | undefined;
let inFlight: Promise<AppPlayer[]> | undefined;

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
    // A HEAD response has the headers of the GET response but no body
    if (method === 'HEAD') {
        return new Response(undefined, { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
    }
    return Response.json(body, { status, headers: CORS_HEADERS });
}

async function fetchUpstreamPlayers(url: string): Promise<AppPlayer[]> {
    const upstream = await fetch(url);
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

/**
 * Get players, reusing a fresh cached response and sharing concurrent upstream requests.
 * @param url - Upstream player list URL
 * @returns Players in the app's format
 */
async function getPlayers(url: string): Promise<AppPlayer[]> {
    const now = Date.now();
    if (cached && now - cached.fetchedAt < UPSTREAM_CACHE_MS) {
        return cached.players;
    }
    inFlight ??= fetchUpstreamPlayers(url)
        .then((players) => {
            cached = { players, fetchedAt: Date.now() };
            return players;
        })
        .finally(() => { inFlight = undefined; });
    return inFlight;
}

/** Forget the cached upstream response (tests only) */
export function resetCache(): void {
    cached = undefined;
    inFlight = undefined;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        if (request.method === 'OPTIONS') {
            return new Response(undefined, { status: 204, headers: CORS_HEADERS });
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response(undefined, { status: 405, headers: { ...CORS_HEADERS, Allow: ALLOWED_METHODS } });
        }

        try {
            return json({ players: await getPlayers(env.PLAYERS_UPSTREAM_URL) }, 200, request.method);
        } catch (error) {
            return json({ error: error instanceof Error ? error.message : 'Upstream request failed' }, 502, request.method);
        }
    },
};
