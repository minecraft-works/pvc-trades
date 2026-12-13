/**
 * The map server's player list, fetched once per second per isolate and shared by every
 * request and stream of the isolate (ADR-027): validated, reshaped for the app and serialised once.
 *
 * @module workers/players/upstream
 */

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
export interface Snapshot {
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
export interface WorkerContext {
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
export async function getSnapshot(url: string, context: WorkerContext | undefined): Promise<Snapshot> {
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
