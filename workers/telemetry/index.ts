/**
 * telemetry — Cloudflare Worker
 *
 * Receives the anonymous performance and error reports of the app
 * (src/telemetry, ADR-028) and writes them to Workers Analytics Engine.
 * Nothing identifying is stored: the visitor's IP address is only the key of
 * the rate limiter, and a report holds numbers, short lists of values and
 * scrubbed error text.
 *
 * Configure `ALLOWED_ORIGINS` in wrangler.toml. Deploy:
 * `cd workers/telemetry && npx wrangler deploy`
 */

/** The part of the Analytics Engine dataset binding used here */
interface AnalyticsEngineDataset {
    writeDataPoint: (point: { indexes: string[]; blobs: string[]; doubles: number[] }) => void;
}

/** The part of the rate limiting binding used here */
interface RateLimiter {
    limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

export interface Env {
    /** Dataset the reports are written to */
    RUM: AnalyticsEngineDataset;
    /** Limits reports per visitor (`[[ratelimits]]` in wrangler.toml) */
    RATE_LIMITER: RateLimiter;
    /** Comma-separated origins of the app, e.g. `https://minecraft-works.github.io,http://localhost:5173` */
    ALLOWED_ORIGINS: string;
}

/** Largest report accepted; must exceed the biggest valid report (20 events of ≤ 160 characters) */
const MAX_BODY_BYTES = 16 * 1024;

// The limits below must match RUM and the report format in src/constants.ts and src/telemetry/batch.ts
const FORMAT_VERSION = 1;
const MAX_EVENTS = 20;
const MAX_MESSAGE_CHARS = 160;
const MAX_VITAL_VALUE = 1_000_000;

const BUILD_ID = /^[\w.-]{1,32}$/;
const SOURCE = /^[\w.~-]{0,100}(?::\d{1,7}:\d{1,7})?$/;
const VITALS: ReadonlySet<string> = new Set(['LCP', 'INP', 'CLS', 'FCP', 'TTFB']);
const RATINGS: ReadonlySet<string> = new Set(['g', 'ni', 'p']);
const ERROR_KINDS: ReadonlySet<string> = new Set(['error', 'rejection']);
const DEVICES: ReadonlySet<string> = new Set(['m', 'd']);
const CONNECTIONS: ReadonlySet<string> = new Set(['slow-2g', '2g', '3g', '4g']);
const NAVIGATIONS: ReadonlySet<string> = new Set(['navigate', 'reload', 'back-forward', 'back-forward-cache', 'prerender', 'restore']);

/** The values every event of a report shares */
interface ReportContext {
    build: string;
    device: string;
    connection: string;
    navigation: string;
}

type DataPoint = Parameters<AnalyticsEngineDataset['writeDataPoint']>[0];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf(value: unknown, allowed: ReadonlySet<string>): value is string {
    return typeof value === 'string' && allowed.has(value);
}

function parseContext(report: Record<string, unknown>): ReportContext | undefined {
    const { b, d, c, nav } = report;
    if (report['v'] !== FORMAT_VERSION || typeof b !== 'string' || !BUILD_ID.test(b) || !isOneOf(d, DEVICES)) {
        return undefined;
    }
    return {
        build: b,
        device: d,
        connection: isOneOf(c, CONNECTIONS) ? c : '',
        navigation: isOneOf(nav, NAVIGATIONS) ? nav : '',
    };
}

function isVitalValue(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_VITAL_VALUE;
}

function isMessage(value: unknown): value is string {
    return typeof value === 'string' && value.length <= MAX_MESSAGE_CHARS;
}

function isSource(value: unknown): value is string {
    return typeof value === 'string' && SOURCE.test(value);
}

/**
 * Turn one event into a data point. Blobs: type, name, rating or error kind,
 * build, device, connection, navigation, message, source (the queries in
 * scripts/telemetry-report.ts and ADR-028 rely on this order).
 * @param context - Values of the report
 * @param event - One entry of the report's `e` list
 * @returns The data point; undefined if the event is not valid
 */
function toDataPoint(context: ReportContext, event: unknown): DataPoint | undefined {
    if (!isRecord(event)) { return undefined; }
    const shared = [context.build, context.device, context.connection, context.navigation];
    const { t, n, v, r, k, m, src } = event;
    if (t === 'vital' && isOneOf(n, VITALS) && isOneOf(r, RATINGS) && isVitalValue(v)) {
        return { indexes: [n], blobs: ['vital', n, r, ...shared, '', ''], doubles: [v] };
    }
    if (t === 'err' && isOneOf(k, ERROR_KINDS) && isMessage(m) && isSource(src)) {
        return { indexes: ['error'], blobs: ['err', 'error', k, ...shared, m, src], doubles: [1] };
    }
    return undefined;
}

/**
 * Validate a report. Invalid events are dropped, not the whole report.
 * @param body - The request body
 * @returns The data points to write; undefined if the body is not a report
 */
function toDataPoints(body: string): DataPoint[] | undefined {
    let report: unknown;
    try {
        report = JSON.parse(body);
    } catch {
        return undefined;
    }
    if (!isRecord(report) || !Array.isArray(report['e'])) { return undefined; }
    const context = parseContext(report);
    if (!context) { return undefined; }
    return report['e']
        .slice(0, MAX_EVENTS)
        .map((event: unknown) => toDataPoint(context, event))
        .filter((point): point is DataPoint => point !== undefined);
}

/**
 * Read a request body, giving up as soon as it is larger than the limit
 * (the Content-Length header can be missing or wrong).
 * @param request - The request
 * @returns The body text; undefined if it is too large
 */
async function readLimited(request: Request): Promise<string | undefined> {
    const reader = request.body?.getReader();
    if (!reader) { return ''; }
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { return text + decoder.decode(); }
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
            await reader.cancel();
            return undefined;
        }
        text += decoder.decode(value, { stream: true });
    }
}

function respond(status: number, origin: string | undefined): Response {
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    if (origin !== undefined) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Content-Type');
        headers.set('Access-Control-Max-Age', '86400');
    }
    return new Response(undefined, { status, headers });
}

/**
 * Reports one isolate accepts per minute while the rate limiter binding fails.
 * Far above the real rate (one beacon per sampled page view), so reports keep
 * flowing, but a flood can't write unbounded data points during an outage.
 */
const FALLBACK_LIMIT_PER_MINUTE = 30;
const MINUTE_MS = 60_000;

let fallbackWindowStart = Number.NEGATIVE_INFINITY;
let fallbackCount = 0;

/**
 * Count a report against the per-isolate cap used while the limiter fails
 * @param now - Current time in ms
 * @returns True when the cap for the current minute is used up
 */
function isOverFallbackLimit(now: number): boolean {
    if (now - fallbackWindowStart >= MINUTE_MS) {
        fallbackWindowStart = now;
        fallbackCount = 0;
    }
    fallbackCount += 1;
    return fallbackCount > FALLBACK_LIMIT_PER_MINUTE;
}

/** Forget the fallback rate limit's count (tests only) */
export function resetFallbackLimit(): void {
    fallbackWindowStart = Number.NEGATIVE_INFINITY;
    fallbackCount = 0;
}

async function isRateLimited(env: Env, request: Request): Promise<boolean> {
    try {
        const { success } = await env.RATE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
        return !success;
    } catch (error) {
        // A broken limiter must not lose the reports: fall back to a per-isolate cap, and say so in Workers Logs
        console.warn('Rate limiter failed, using the per-isolate cap:', error);
        return isOverFallbackLimit(Date.now());
    }
}

async function collect(request: Request, env: Env, origin: string | undefined): Promise<Response> {
    if (origin === undefined) { return respond(403, undefined); }
    const declared = Number(request.headers.get('Content-Length') ?? 0);
    if (declared > MAX_BODY_BYTES) { return respond(413, origin); }
    if (await isRateLimited(env, request)) { return respond(429, origin); }
    const body = await readLimited(request);
    if (body === undefined) { return respond(413, origin); }
    const points = toDataPoints(body);
    if (!points) { return respond(400, origin); }
    for (const point of points) {
        try {
            env.RUM.writeDataPoint(point);
        } catch {
            // Reports are best effort
        }
    }
    return respond(204, origin);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        if (new URL(request.url).pathname !== '/collect') {
            return new Response(undefined, { status: 404 });
        }
        const requestOrigin = request.headers.get('Origin');
        const allowed = env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim());
        const origin = requestOrigin !== null && allowed.includes(requestOrigin) ? requestOrigin : undefined;
        if (request.method === 'OPTIONS') { return respond(204, origin); }
        if (request.method !== 'POST') {
            return new Response(undefined, { status: 405, headers: { Allow: 'POST, OPTIONS', Vary: 'Origin' } });
        }
        return collect(request, env, origin);
    },
};
