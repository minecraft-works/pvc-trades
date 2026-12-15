import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import worker, { type Env, resetFallbackLimit } from './index.js';

const APP_ORIGIN = 'https://minecraft-works.github.io';
const ALLOW_ORIGIN = 'Access-Control-Allow-Origin';
const WORKER_URL = 'https://pvc-telemetry.test';
const APP_HEADERS = { Origin: APP_ORIGIN };
const BUILD = 'a1b2c3d';

function makeEnv() {
    const writeDataPoint = vi.fn();
    const limit = vi.fn(() => Promise.resolve({ success: true }));
    const env: Env = {
        RUM: { writeDataPoint },
        RATE_LIMITER: { limit },
        ALLOWED_ORIGINS: `${APP_ORIGIN}, http://localhost:5173`,
    };
    return { env, writeDataPoint, limit };
}

const VITAL = { t: 'vital', n: 'INP', v: 184, r: 'ni' };
const ERROR = { t: 'err', k: 'rejection', m: 'Cannot read properties of undefined (reading …)', src: 'index-Ab12.js:1:2345' };

function report(events: unknown[], extra: Record<string, unknown> = {}): string {
    return JSON.stringify({ v: 1, b: BUILD, d: 'm', c: '4g', nav: 'navigate', e: events, ...extra });
}

function post(body: string, headers: Record<string, string> = APP_HEADERS, path = '/collect'): Request {
    return new Request(`${WORKER_URL}${path}`, { method: 'POST', body, headers });
}

/**
 * A response's headers
 * @param response - Response
 * @returns Its headers by lowercase name
 */
function headersOf(response: Response): Record<string, string> {
    return Object.fromEntries(response.headers);
}

describe('telemetry worker: accepted reports', () => {
    beforeEach(() => {
        resetFallbackLimit();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    test('stores the events of a valid report and answers 204 for the app origin', async () => {
        const { env, writeDataPoint } = makeEnv();

        const response = await worker.fetch(post(report([VITAL, ERROR])), env);

        expect(response.status).toBe(204);
        expect(response.headers.get(ALLOW_ORIGIN)).toBe(APP_ORIGIN);
        expect(response.headers.get('Vary')).toBe('Origin');
        expect(writeDataPoint).toHaveBeenCalledTimes(2);
        expect(writeDataPoint).toHaveBeenNthCalledWith(1, {
            indexes: ['INP'],
            blobs: ['vital', 'INP', 'ni', BUILD, 'm', '4g', 'navigate', '', ''],
            doubles: [184],
        });
        expect(writeDataPoint).toHaveBeenNthCalledWith(2, {
            indexes: ['error'],
            blobs: ['err', 'error', 'rejection', BUILD, 'm', '4g', 'navigate', ERROR.m, ERROR.src],
            doubles: [1],
        });
    });

    test('drops invalid events and keeps the valid ones', async () => {
        const { env, writeDataPoint } = makeEnv();
        const events = [
            { ...VITAL, n: 'FID' },
            { ...VITAL, v: -1 },
            { ...VITAL, v: 'fast' },
            { ...VITAL, r: 'great' },
            { ...ERROR, k: 'crash' },
            { ...ERROR, m: 'x'.repeat(161) },
            { ...ERROR, src: 'https://example.test/app.js?x=1' },
            { t: 'click' },
            'text',
            undefined,
            VITAL,
        ];

        const response = await worker.fetch(post(report(events)), env);

        expect(response.status).toBe(204);
        expect(writeDataPoint).toHaveBeenCalledTimes(1);
    });

    test('stores at most 20 events of a report', async () => {
        const { env, writeDataPoint } = makeEnv();

        await worker.fetch(post(report(Array.from({ length: 30 }, () => VITAL))), env);

        expect(writeDataPoint).toHaveBeenCalledTimes(20);
    });

    test('leaves out an unknown connection or navigation type instead of storing it', async () => {
        const { env, writeDataPoint } = makeEnv();

        await worker.fetch(post(report([VITAL], { c: 'wifi', nav: 'https://x.test/?q=1' })), env);

        expect(writeDataPoint).toHaveBeenCalledWith(expect.objectContaining({
            blobs: ['vital', 'INP', 'ni', BUILD, 'm', '', '', '', ''],
        }));
    });

    test('answers 204 even when Analytics Engine fails', async () => {
        const { env, writeDataPoint } = makeEnv();
        writeDataPoint.mockImplementation(() => { throw new Error('write failed'); });

        const response = await worker.fetch(post(report([VITAL, ERROR])), env);

        expect(response.status).toBe(204);
        expect(writeDataPoint).toHaveBeenCalledTimes(2);
    });

    test('still stores reports when the rate limiter fails, logs it, and caps them per minute', async () => {
        vi.useFakeTimers();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* checked below */ });
        const { env, writeDataPoint, limit } = makeEnv();
        limit.mockRejectedValue(new Error('unavailable'));
        const send = async () => {
            const response = await worker.fetch(post(report([VITAL])), env);
            return response.status;
        };

        const statuses = await Promise.all(Array.from({ length: 31 }, () => send()));
        vi.advanceTimersByTime(60_000);
        const nextMinute = await send();

        expect(statuses.filter(status => status === 204)).toHaveLength(30);
        expect(statuses.filter(status => status === 429)).toHaveLength(1);
        expect(nextMinute).toBe(204);
        expect(writeDataPoint).toHaveBeenCalledTimes(31);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Rate limiter failed'), expect.any(Error));
    });
});

describe('telemetry worker: rejected requests', () => {
    test('rejects other origins and requests without one with 403 and stores nothing', async () => {
        const { env, writeDataPoint, limit } = makeEnv();

        for (const headers of [{ Origin: 'https://evil.test' }, {}]) {
            const response = await worker.fetch(post(report([VITAL]), headers), env);
            expect(response.status).toBe(403);
            expect(response.headers.get(ALLOW_ORIGIN)).toBeNull();
        }
        expect(writeDataPoint).not.toHaveBeenCalled();
        expect(limit).not.toHaveBeenCalled();
    });

    test('answers 413 when the body is too large, whatever Content-Length says', async () => {
        const { env, writeDataPoint } = makeEnv();
        const big = report([VITAL], { padding: 'x'.repeat(17 * 1024) });

        const declared = await worker.fetch(post(big, { ...APP_HEADERS, 'Content-Length': String(big.length) }), env);
        const understated = await worker.fetch(post(big, { ...APP_HEADERS, 'Content-Length': '10' }), env);

        expect(declared.status).toBe(413);
        expect(understated.status).toBe(413);
        expect(writeDataPoint).not.toHaveBeenCalled();
    });

    test('answers 429 when the visitor is rate limited, keyed by the connecting IP', async () => {
        const { env, writeDataPoint, limit } = makeEnv();
        limit.mockResolvedValue({ success: false });

        const response = await worker.fetch(post(report([VITAL]), { ...APP_HEADERS, 'CF-Connecting-IP': '203.0.113.9' }), env);

        expect(response.status).toBe(429);
        expect(limit).toHaveBeenCalledWith({ key: '203.0.113.9' });
        expect(writeDataPoint).not.toHaveBeenCalled();
    });

    test.each([
        ['not JSON', 'hello'],
        ['no events list', JSON.stringify({ v: 1, b: BUILD, d: 'm' })],
        ['another format version', report([VITAL], { v: 2 })],
        ['a bad build id', report([VITAL], { b: 'x y/z' })],
        ['a bad device', report([VITAL], { d: 'tablet' })],
        ['an empty body', ''],
    ])('answers 400 and stores nothing for %s', async (_name, body) => {
        const { env, writeDataPoint } = makeEnv();

        const response = await worker.fetch(post(body), env);

        expect(response.status).toBe(400);
        expect(writeDataPoint).not.toHaveBeenCalled();
    });
});

describe('telemetry worker: preflight and routing', () => {
    test('answers the preflight with the allow-listed origin only', async () => {
        const { env } = makeEnv();
        const preflight = (origin: string) => worker.fetch(new Request(`${WORKER_URL}/collect`, { method: 'OPTIONS', headers: { Origin: origin } }), env);

        const allowed = await preflight('http://localhost:5173');
        const foreign = await preflight('https://evil.test');

        expect(allowed.status).toBe(204);
        expect(allowed.headers.get(ALLOW_ORIGIN)).toBe('http://localhost:5173');
        expect(allowed.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
        expect(foreign.status).toBe(204);
        expect(foreign.headers.get(ALLOW_ORIGIN)).toBeNull();
    });

    test('answers 404 for other paths', async () => {
        const { env } = makeEnv();

        const otherPath = await worker.fetch(post(report([VITAL]), APP_HEADERS, '/'), env);

        expect(otherPath.status).toBe(404);
    });

    test('answers 405 with the allowed methods for other methods on /collect', async () => {
        const { env } = makeEnv();

        const response = await worker.fetch(new Request(`${WORKER_URL}/collect`), env);

        expect(response.status).toBe(405);
        expect(response.headers.get('Allow')).toBe('POST, OPTIONS');
    });

    test('pins every header of each kind of answer', async () => {
        const { env, limit } = makeEnv();
        const cors = {
            'vary': 'Origin', 'cache-control': 'no-store', 'access-control-allow-origin': APP_ORIGIN,
            'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type', 'access-control-max-age': '86400',
        };
        const big = report([VITAL], { padding: 'x'.repeat(17 * 1024) });

        expect(headersOf(await worker.fetch(post(report([VITAL])), env))).toEqual(cors);
        expect(headersOf(await worker.fetch(new Request(`${WORKER_URL}/collect`, { method: 'OPTIONS', headers: APP_HEADERS }), env))).toEqual(cors);
        expect(headersOf(await worker.fetch(post('hello'), env))).toEqual(cors);
        expect(headersOf(await worker.fetch(post(big), env))).toEqual(cors);
        expect(headersOf(await worker.fetch(post(report([VITAL]), {}), env))).toEqual({ 'vary': 'Origin', 'cache-control': 'no-store' });
        expect(headersOf(await worker.fetch(new Request(`${WORKER_URL}/collect`, { headers: APP_HEADERS }), env))).toEqual({ vary: 'Origin', allow: 'POST, OPTIONS' });
        expect(headersOf(await worker.fetch(post(report([VITAL]), APP_HEADERS, '/'), env))).toEqual({});
        limit.mockResolvedValue({ success: false });
        expect(headersOf(await worker.fetch(post(report([VITAL])), env))).toEqual(cors);
    });

    test('checks a declared size before the rate limiter', async () => {
        const { env, limit } = makeEnv();
        const big = report([VITAL], { padding: 'x'.repeat(17 * 1024) });

        const declared = await worker.fetch(post(big, { ...APP_HEADERS, 'Content-Length': String(big.length) }), env);

        expect(declared.status).toBe(413);
        expect(limit).not.toHaveBeenCalled();
    });
});

/**
 * The `ALLOWED_ORIGINS` of each `[…vars]` table in wrangler.toml
 * @returns Origins by table name (`vars`, `env.dev.vars`)
 */
function allowedOriginsByTable(): Map<string, string[]> {
    const toml = readFileSync(new URL('wrangler.toml', import.meta.url), 'utf8');
    const origins = new Map<string, string[]>();
    let table = '';
    for (const line of toml.split(/\r?\n/)) {
        table = /^\[(?<name>[\w.]+)\]$/.exec(line.trim())?.groups?.['name'] ?? table;
        const value = /^ALLOWED_ORIGINS\s*=\s*"(?<origins>[^"]*)"/.exec(line.trim())?.groups?.['origins'];
        if (value !== undefined) { origins.set(table, value.split(',').map(origin => origin.trim())); }
    }
    return origins;
}

describe('telemetry worker: configuration', () => {
    test('production accepts only the site; localhost only in the dev environment', () => {
        const origins = allowedOriginsByTable();

        // Lighthouse CI and local previews serve the production build on localhost
        expect(origins.get('vars')).toEqual([APP_ORIGIN]);
        expect(origins.get('env.dev.vars')).toEqual(expect.arrayContaining(['http://localhost:5173', 'http://localhost:4173']));
    });
});
