/**
 * sync — Cloudflare Worker
 *
 * Device sync (ADR-045, docs/sync-protocol.md): keeps a player's cart, route,
 * progress, watchlist, hidden shops and preferences the same on their
 * browsers and in the game mod. Each account is a SQLite-backed Durable
 * Object (sync-account.ts) that holds the data and the devices' WebSockets;
 * one more object (pairing-directory.ts) maps pairing codes to accounts. This
 * Worker only routes, checks origins and sizes, and limits account creation
 * and pairing per IP address. No account has a name, email or password: a
 * device holds a token, and a paired device lets another one join.
 *
 * Routes (every answer `Cache-Control: no-store`):
 * - `POST /accounts` `{ name, kind }` → 201 `{ token, deviceId }`
 * - `POST /pairing` (token) → 201 `{ code, expiresAt }`
 * - `POST /pairing/claim` `{ code, name, kind }` → 201 `{ token, deviceId }`
 * - `GET /devices` (token) → `{ devices, self }`; `DELETE /devices/<id>` (token) → 204
 * - `DELETE /account` (token) → 204
 * - `POST /shops` (a game mod's token) → 204: a server shop seen in the game, kept by the
 *   `ShopReports` object and published to the admin shops' KV (ADR-048, shop-reports.ts);
 *   202 pending when the account is not in the `TRUSTED_SHOP_REPORTERS` secret
 * - `GET /ws?a=<account id>` → WebSocket; the token comes in the first message
 * Tokens travel in `Authorization: Bearer`, never in a URL (Workers Logs keep URLs).
 *
 * Deploy: `cd workers/sync && npx wrangler deploy`
 */

import * as v from 'valibot';

import { DeviceRegistrationSchema, isAccountId, ReportedShopSchema, splitToken } from '../../src/sync/sync-protocol.js';
import type { KvStore } from '../shops/kv-store.js';
import { ACCOUNT_ID_BYTES, randomBase64Url } from './crypto.js';
import { bearerToken, emptyResponse, errorResponse, internalRequest, jsonResponse, readJson } from './http.js';
import { PAIRING_DIRECTORY_NAME } from './pairing-directory.js';
import type { DurableObjectNamespace, DurableObjectStub, RateLimiter } from './runtime.js';
import { SHOP_REPORTS_NAME } from './shop-reports.js';

export { PairingDirectory } from './pairing-directory.js';
export { ShopReports } from './shop-reports.js';
export { SyncAccount } from './sync-account.js';

export interface Env {
    /** One object per account (`SyncAccount`) */
    SYNC_ACCOUNT: DurableObjectNamespace;
    /** The pairing directory (`PairingDirectory`), one object */
    PAIRING: DurableObjectNamespace;
    /** The shops reported from the game (`ShopReports`), one object */
    SHOP_REPORTS: DurableObjectNamespace;
    /** Limits account creation and code claims per IP address, and shop reports per account and IP address (`[[ratelimits]]` in wrangler.toml) */
    RATE_LIMITER: RateLimiter;
    /** Comma-separated origins of the app; requests without an Origin (the game mod) are allowed too */
    ALLOWED_ORIGINS: string;
    /** The shops Worker's admin shops namespace, where `ShopReports` publishes the reported shops; `POST /shops` answers 503 without it */
    ADMIN_SHOPS_KV?: KvStore;
    /** Secret: comma-separated account ids whose shop reports publish; anyone else's wait as pending (ADR-048) */
    TRUSTED_SHOP_REPORTERS?: string;
}

/** What an account object answers for a new device */
const NewDeviceSchema = v.object({ deviceId: v.string(), secret: v.string() });

/** What the directory answers for a claimed code */
const ClaimSchema = v.object({ accountId: v.string() });

/** What an account object answers for a token: the device and its kind */
const AuthSchema = v.object({ deviceId: v.string(), kind: v.picklist(['web', 'mod']) });

/**
 * The object of an account
 * @param env - Bindings
 * @param accountId - Account id
 * @returns Stub
 */
function account(env: Env, accountId: string): DurableObjectStub {
    return env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName(accountId));
}

/**
 * The pairing directory
 * @param env - Bindings
 * @returns Stub
 */
function directory(env: Env): DurableObjectStub {
    return env.PAIRING.get(env.PAIRING.idFromName(PAIRING_DIRECTORY_NAME));
}

/**
 * Whether a caller made too many requests of a kind; a failing limiter refuses (fail closed)
 * @param env - Bindings
 * @param key - What is counted, e.g. `account:<IP address>`
 * @returns True to refuse
 */
async function isRateLimited(env: Env, key: string): Promise<boolean> {
    try {
        const { success } = await env.RATE_LIMITER.limit({ key });
        return !success;
    } catch (error) {
        console.warn('Rate limiter failed, refusing:', error);
        return true;
    }
}

/**
 * The rate limiter's key for a kind of request from the caller's IP address
 * @param request - Request
 * @param kind - What is limited
 * @returns Key
 */
function ipKey(request: Request, kind: string): string {
    return `${kind}:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`;
}

/**
 * The account object's answer for a new device, as the device's credentials
 * @param response - Answer of `/init` or `/register`
 * @param accountId - Account id
 * @returns 201 `{ token, deviceId }`, or the object's error
 */
async function credentials(response: Response, accountId: string): Promise<Response> {
    if (response.status !== 201) { return response; }
    const parsed = v.safeParse(NewDeviceSchema, await response.json());
    if (!parsed.success) { return errorResponse(500, 'internal'); }
    return jsonResponse(201, { token: `${accountId}.${parsed.output.secret}`, deviceId: parsed.output.deviceId });
}

async function createAccount(request: Request, env: Env): Promise<Response> {
    if (await isRateLimited(env, ipKey(request, 'account'))) { return errorResponse(429, 'rate-limited'); }
    const body = await readJson(request);
    const registration = v.safeParse(DeviceRegistrationSchema, body?.value);
    if (!registration.success) { return errorResponse(400, 'invalid'); }
    const accountId = randomBase64Url(ACCOUNT_ID_BYTES);
    const { name, kind } = registration.output;
    const response = await account(env, accountId).fetch(internalRequest('/init', {
        method: 'POST',
        body: JSON.stringify({ accountId, name, kind }),
    }));
    return credentials(response, accountId);
}

async function createPairingCode(request: Request, env: Env): Promise<Response> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return errorResponse(401, 'unauthorized'); }
    const auth = await account(env, parts.accountId).fetch(internalRequest('/auth', { headers: { Authorization: `Bearer ${token}` } }));
    if (!auth.ok) { return errorResponse(401, 'unauthorized'); }
    return directory(env).fetch(internalRequest('/create', { method: 'POST', body: JSON.stringify({ accountId: parts.accountId }) }));
}

async function claimPairingCode(request: Request, env: Env): Promise<Response> {
    if (await isRateLimited(env, ipKey(request, 'claim'))) { return errorResponse(429, 'rate-limited'); }
    const body = await readJson(request);
    const registration = v.safeParse(DeviceRegistrationSchema, body?.value);
    if (!registration.success || registration.output.code === undefined) { return errorResponse(400, 'invalid'); }
    const { name, kind, code } = registration.output;
    const claim = await directory(env).fetch(internalRequest('/claim', { method: 'POST', body: JSON.stringify({ code }) }));
    if (!claim.ok) { return errorResponse(404, 'unknown-code'); }
    const parsed = v.safeParse(ClaimSchema, await claim.json());
    if (!parsed.success) { return errorResponse(500, 'internal'); }
    const { accountId } = parsed.output;
    const response = await account(env, accountId).fetch(internalRequest('/register', { method: 'POST', body: JSON.stringify({ name, kind }) }));
    return credentials(response, accountId);
}

/**
 * Pass a request with the device's token to its account object
 * @param request - Request
 * @param env - Bindings
 * @param path - Path for the object
 * @returns The object's answer
 */
async function forwardWithToken(request: Request, env: Env, path: string): Promise<Response> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return errorResponse(401, 'unauthorized'); }
    return account(env, parts.accountId).fetch(internalRequest(path, { method: request.method, headers: { Authorization: `Bearer ${token}` } }));
}

/**
 * Take in a server shop a game mod saw (ADR-048): kept by the shop reports'
 * object, which publishes it for the shops Worker
 * @param request - `POST /shops` with a mod's token and the shop
 * @param env - Bindings
 * @returns 204 when published, 202 `{ status: "pending" }` from an account not trusted; 401 for a bad token,
 * 403 for a browser's, 429 above 10 a minute per account or IP address, 400 for an invalid shop
 */
async function reportShop(request: Request, env: Env): Promise<Response> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return errorResponse(401, 'unauthorized'); }
    const auth = await account(env, parts.accountId).fetch(internalRequest('/auth', { headers: { Authorization: `Bearer ${token}` } }));
    if (!auth.ok) { return errorResponse(401, 'unauthorized'); }
    const device = v.safeParse(AuthSchema, await auth.json());
    if (!device.success) { return errorResponse(500, 'internal'); }
    // A device says its own kind, so this keeps browsers out but proves no game: the limits below bound the rest
    if (device.output.kind !== 'mod') { return errorResponse(403, 'mod-only'); }
    if (!env.ADMIN_SHOPS_KV) { return errorResponse(503, 'unavailable'); }
    if (await isRateLimited(env, `shop:${parts.accountId}`) || await isRateLimited(env, ipKey(request, 'shop'))) {
        return errorResponse(429, 'rate-limited');
    }
    const body = await readJson(request);
    const shop = v.safeParse(ReportedShopSchema, body?.value);
    if (!shop.success) { return errorResponse(400, 'invalid'); }
    const reports = env.SHOP_REPORTS.get(env.SHOP_REPORTS.idFromName(SHOP_REPORTS_NAME));
    return reports.fetch(internalRequest('/report', { method: 'POST', body: JSON.stringify({ by: parts.accountId, shop: shop.output }) }));
}

async function upgrade(request: Request, env: Env, url: URL): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') { return errorResponse(426, 'websocket-only'); }
    const accountId = url.searchParams.get('a') ?? '';
    if (!isAccountId(accountId)) { return errorResponse(400, 'invalid'); }
    return account(env, accountId).fetch(new Request(internalRequest('/ws'), request));
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
    const { pathname } = url;
    const call = `${request.method} ${pathname}`;
    if (call === 'GET /ws') { return upgrade(request, env, url); }
    if (call === 'POST /accounts') { return createAccount(request, env); }
    if (call === 'POST /pairing') { return createPairingCode(request, env); }
    if (call === 'POST /pairing/claim') { return claimPairingCode(request, env); }
    if (call === 'POST /shops') { return reportShop(request, env); }
    if (call === 'GET /devices' || call === 'DELETE /account' || (request.method === 'DELETE' && /^\/devices\/[\w-]{1,32}$/u.test(pathname))) {
        return forwardWithToken(request, env, pathname);
    }
    return errorResponse(404, 'not-found');
}

/**
 * Add the CORS headers for an allowed browser origin
 * @param response - Answer
 * @param origin - The request's origin
 * @returns The answer with CORS headers
 */
function withCors(response: Response, origin: string): Response {
    const result = new Response(response.body, response);
    result.headers.set('Access-Control-Allow-Origin', origin);
    result.headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    result.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    result.headers.set('Access-Control-Max-Age', '86400');
    result.headers.append('Vary', 'Origin');
    return result;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const origin = request.headers.get('Origin');
        const allowed = env.ALLOWED_ORIGINS.split(',').map(entry => entry.trim());
        if (origin !== null && !allowed.includes(origin)) { return errorResponse(403, 'origin'); }
        if (request.method === 'OPTIONS') { return origin === null ? emptyResponse(204) : withCors(emptyResponse(204), origin); }
        let response: Response;
        try {
            response = await route(request, env, url);
        } catch (error) {
            console.error('Sync request failed:', error);
            response = errorResponse(500, 'internal');
        }
        // The WebSocket handshake answer goes back untouched (copying it would lose the socket)
        return response.status === 101 || origin === null ? response : withCors(response, origin);
    },
};
