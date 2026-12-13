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
 * - `POST /map-art` (a game mod's token) → 204: a map art picture seen in the game, written to
 *   the history Worker's D1 database (ADR-049, map-art-reports.ts); 202 pending as for shops
 * - `POST /map-art/piece` (a game mod's token, or a trusted account's browser arranging maps by
 *   hand) → 204: a larger picture, maps side by side, laid out from pictures sent before
 *   (map-art-pieces.ts); 409 names the missing ones
 * - `DELETE /map-art/piece/<key>` (a trusted account's token) → 204: takes a larger picture off
 *   the website for good (a mod's report doesn't bring it back; a layout saved by hand does)
 * - `POST /map-art/groups` `{ maps, to }` (a trusted account's token) ? 204: puts maps in a group
 *   made by hand for the page's Similar order, or back to the automatic grouping (without `to`);
 *   `DELETE /map-art/groups/<id>` ? 204: ungroups it (map-art-groups.ts, ADR-049 section 15)
 * - `POST /map-art/seen` (a game mod's token) → 204: item frames where pictures and pieces sent
 *   before hang (map-art-places.ts); 202 pending as for shops
 * - `POST /map-art/bundles` (a game mod's token) → 204: the bundles of maps a listed shop's trade
 *   window offers, and how many maps each holds (map-art-bundles.ts); 202 pending as for shops
 * - `GET /ws?a=<account id>` → WebSocket; the token comes in the first message
 * Tokens travel in `Authorization: Bearer`, never in a URL (Workers Logs keep URLs).
 *
 * Deploy: `cd workers/sync && npx wrangler deploy`
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { MapArtBundlesSchema, MapArtGroupMoveSchema, MapArtPieceSchema, MapArtReportSchema, MapArtSeenSchema } from '../../src/contracts/map-art-reports.js';
import { ReportedShopSchema } from '../../src/contracts/reported-shops.js';
import { DeviceRegistrationSchema } from '../../src/contracts/sync-devices.js';
import { isAccountId, splitToken } from '../../src/contracts/sync-tokens.js';
import type { D1Database } from '../history/d1.js';
import type { KvStore } from '../shops/kv-store.js';
import { ACCOUNT_ID_BYTES, randomBase64Url } from './crypto.js';
import { bearerToken, emptyResponse, errorResponse, internalRequest, jsonResponse, readJson } from './http.js';
import { storeMapArtBundles } from './map-art-bundles.js';
import { moveMapArtGroup, ungroupMapArt } from './map-art-groups.js';
import { hideMapArtPiece, storeMapArtPiece } from './map-art-pieces.js';
import { storeMapArtSeen } from './map-art-places.js';
import { storeMapArt } from './map-art-reports.js';
import { PAIRING_DIRECTORY_NAME } from './pairing-directory.js';
import type { DurableObjectNamespace, DurableObjectStub, RateLimiter } from './runtime.js';
import { SHOP_REPORTS_NAME, trustedAccounts } from './shop-reports.js';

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
    /** Limits map art pictures per account and IP address: more than shops, as they come one at a time */
    MAP_ART_LIMITER: RateLimiter;
    /** Comma-separated origins of the app; requests without an Origin (the game mod) are allowed too */
    ALLOWED_ORIGINS: string;
    /** The shops Worker's admin shops namespace, where `ShopReports` publishes the reported shops; `POST /shops` answers 503 without it */
    ADMIN_SHOPS_KV?: KvStore;
    /** The history Worker's database, where map art pictures go; `POST /map-art` answers 503 without it */
    HISTORY_DB?: D1Database;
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
 * @param limiter - The limiter
 * @param key - What is counted, e.g. `account:<IP address>`
 * @returns True to refuse
 */
async function isRateLimited(limiter: RateLimiter, key: string): Promise<boolean> {
    try {
        const { success } = await limiter.limit({ key });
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
    if (await isRateLimited(env.RATE_LIMITER, ipKey(request, 'account'))) { return errorResponse(429, 'rate-limited'); }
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
    if (await isRateLimited(env.RATE_LIMITER, ipKey(request, 'claim'))) { return errorResponse(429, 'rate-limited'); }
    const body = await readJson(request);
    const registration = v.safeParse(DeviceRegistrationSchema, body?.value);
    if (!registration.success || registration.output.code === undefined) { return errorResponse(400, 'invalid'); }
    const { name, kind, code } = registration.output;
    const claim = await directory(env).fetch(internalRequest('/claim', { method: 'POST', body: JSON.stringify({ code }) }));
    // 429 `rate-limited`: too many wrong codes from everyone this window (pairing-store.ts)
    if (claim.status === 429) { return claim; }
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

/** The account of an accepted report, and the kind of device that sent it */
interface Reporter {
    readonly accountId: string;
    readonly kind: 'web' | 'mod';
}

/**
 * The account of a game mod's report, within its kind's rate limit
 * @param request - Request with the token
 * @param env - Bindings
 * @param limit - The kind of report and its limiter, which counts per account and per IP address
 * @param limit.kind - What is limited (`shop`, `map-art`)
 * @param limit.limiter - Its limiter
 * @param limit.trustedBrowsers - A browser of a trusted account may send it too (arranging map art by hand)
 * @returns The account and its device's kind, or the answer for a bad token (401), a browser's (403) or too many reports (429)
 */
async function gameReporter(request: Request, env: Env, limit: { readonly kind: string; readonly limiter: RateLimiter; readonly trustedBrowsers?: boolean }): Promise<Reporter | Response> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return errorResponse(401, 'unauthorized'); }
    const auth = await account(env, parts.accountId).fetch(internalRequest('/auth', { headers: { Authorization: `Bearer ${token}` } }));
    if (!auth.ok) { return errorResponse(401, 'unauthorized'); }
    const device = v.safeParse(AuthSchema, await auth.json());
    if (!device.success) { return errorResponse(500, 'internal'); }
    // A device says its own kind, so this keeps browsers out but proves no game: rate limits and trusted accounts bound the rest
    const browserAllowed = limit.trustedBrowsers === true && trustedAccounts(env).has(parts.accountId);
    if (device.output.kind !== 'mod' && !browserAllowed) { return errorResponse(403, 'mod-only'); }
    if (await isRateLimited(limit.limiter, `${limit.kind}:${parts.accountId}`) || await isRateLimited(limit.limiter, ipKey(request, limit.kind))) {
        return errorResponse(429, 'rate-limited');
    }
    return { accountId: parts.accountId, kind: device.output.kind };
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
    if (!env.ADMIN_SHOPS_KV) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'shop', limiter: env.RATE_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const { accountId } = reporter;
    const body = await readJson(request);
    const shop = v.safeParse(ReportedShopSchema, body?.value);
    if (!shop.success) { return errorResponse(400, 'invalid'); }
    const reports = env.SHOP_REPORTS.get(env.SHOP_REPORTS.idFromName(SHOP_REPORTS_NAME));
    return reports.fetch(internalRequest('/report', { method: 'POST', body: JSON.stringify({ by: accountId, shop: shop.output }) }));
}

/**
 * Take in a map art picture a game mod saw (ADR-049), into the history database
 * @param request - `POST /map-art` with a mod's token and the picture
 * @param env - Bindings
 * @returns 204 when published, 202 `{ status: "pending" }` from an account not trusted; 401 for a bad token,
 * 403 for a browser's, 429 above 30 a minute per account or IP address, 400 for an invalid report or picture
 */
async function reportMapArt(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const { accountId } = reporter;
    const body = await readJson(request, SYNC_LIMITS.MAX_MAP_ART_BYTES);
    const report = v.safeParse(MapArtReportSchema, body?.value);
    if (!report.success) { return errorResponse(400, 'invalid'); }
    const outcome = await storeMapArt(env.HISTORY_DB, { by: accountId, report: report.output, trusted: trustedAccounts(env), now: Date.now() });
    if (outcome === 'invalid') { return errorResponse(400, 'invalid'); }
    return outcome === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/**
 * Take in a larger map art picture a game mod saw on a wall (ADR-049): the layout of pictures it sent before
 * @param request - `POST /map-art/piece` with a mod's token and the piece
 * @param env - Bindings
 * @returns 204 when published, 202 pending, 409 `missing-pictures` with the hashes to send first; else as `POST /map-art`
 */
async function reportMapArtPiece(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER, trustedBrowsers: true });
    if (reporter instanceof Response) { return reporter; }
    const body = await readJson(request, SYNC_LIMITS.MAX_MAP_ART_BYTES);
    const piece = v.safeParse(MapArtPieceSchema, body?.value);
    if (!piece.success) { return errorResponse(400, 'invalid'); }
    const outcome = await storeMapArtPiece(env.HISTORY_DB, { by: reporter.accountId, byHand: reporter.kind === 'web', piece: piece.output, trusted: trustedAccounts(env), now: Date.now() });
    if (outcome.status === 'missing') { return jsonResponse(409, { error: 'missing-pictures', missing: outcome.missing }); }
    return outcome.status === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/**
 * Take in item frames where a game mod saw map art it sent before (ADR-049 section 10)
 * @param request - `POST /map-art/seen` with a mod's token and the places
 * @param env - Bindings
 * @returns 204 when published, 202 pending; else as `POST /map-art`
 */
async function reportMapArtSeen(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const { accountId } = reporter;
    const body = await readJson(request, SYNC_LIMITS.MAX_MESSAGE_BYTES);
    const seen = v.safeParse(MapArtSeenSchema, body?.value);
    if (!seen.success) { return errorResponse(400, 'invalid'); }
    const outcome = await storeMapArtSeen(env.HISTORY_DB, { by: accountId, seen: seen.output, trusted: trustedAccounts(env), now: Date.now() });
    return outcome === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/**
 * Take in the bundles of maps a listed shop's trade window offers (ADR-049 section 13)
 * @param request - `POST /map-art/bundles` with a mod's token, the shop's place and its bundles
 * @param env - Bindings
 * @returns 204 when published, 202 pending; else as `POST /map-art`
 */
async function reportMapArtBundles(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const body = await readJson(request, SYNC_LIMITS.MAX_MESSAGE_BYTES);
    const report = v.safeParse(MapArtBundlesSchema, body?.value);
    if (!report.success) { return errorResponse(400, 'invalid'); }
    const outcome = await storeMapArtBundles(env.HISTORY_DB, { by: reporter.accountId, report: report.output, trusted: trustedAccounts(env), now: Date.now() });
    return outcome === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/**
 * Take a larger map art picture off the website (a wrong wall, a layout arranged badly): only a trusted
 * account, from its browser or its mod. The picture stays removed when a mod reports the wall again; a layout
 * saved by hand brings it back
 * @param request - `DELETE /map-art/piece/<key>` with a token
 * @param env - Bindings
 * @param key - The piece's key
 * @returns 204 when removed, 404 for a piece the database doesn't have, 403 `not-trusted`; else as `POST /map-art`
 */
async function removeMapArtPiece(request: Request, env: Env, key: string): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER, trustedBrowsers: true });
    if (reporter instanceof Response) { return reporter; }
    if (!trustedAccounts(env).has(reporter.accountId)) { return errorResponse(403, 'not-trusted'); }
    const removed = await hideMapArtPiece(env.HISTORY_DB, { key, by: reporter.accountId, now: Date.now() });
    return removed ? emptyResponse(204) : errorResponse(404, 'not-found');
}

/**
 * Who may change the groups of map art: a trusted account, from its browser or its mod
 * @param request - The request with a token
 * @param env - Bindings
 * @returns The account, or the answer that refuses it
 */
async function groupEditor(request: Request, env: Env): Promise<string | Response> {
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER, trustedBrowsers: true });
    if (reporter instanceof Response) { return reporter; }
    return trustedAccounts(env).has(reporter.accountId) ? reporter.accountId : errorResponse(403, 'not-trusted');
}

/**
 * Put maps in a group made by hand for the Map Art page's Similar order, or back to the automatic grouping (ADR-049 section 15)
 * @param request - `POST /map-art/groups` with a token and `{ maps, to }`
 * @param env - Bindings
 * @returns 204; 403 `not-trusted`, 400 for an invalid body; else as `POST /map-art`
 */
async function moveMapArtToGroup(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const by = await groupEditor(request, env);
    if (by instanceof Response) { return by; }
    const body = await readJson(request, SYNC_LIMITS.MAX_GROUP_BYTES);
    const move = v.safeParse(MapArtGroupMoveSchema, body?.value);
    if (!move.success) { return errorResponse(400, 'invalid'); }
    await moveMapArtGroup(env.HISTORY_DB, { by, now: Date.now(), move: move.output });
    return emptyResponse(204);
}

/**
 * Ungroup a group made by hand: its maps go back to the automatic grouping
 * @param request - `DELETE /map-art/groups/<id>` with a token
 * @param env - Bindings
 * @param id - The group
 * @returns 204, 404 for a group the database doesn't have; else as `POST /map-art/groups`
 */
async function ungroupMapArtGroup(request: Request, env: Env, id: string): Promise<Response> {
    if (!env.HISTORY_DB) { return errorResponse(503, 'unavailable'); }
    const by = await groupEditor(request, env);
    if (by instanceof Response) { return by; }
    return await ungroupMapArt(env.HISTORY_DB, { by, id, now: Date.now() }) ? emptyResponse(204) : errorResponse(404, 'not-found');
}

async function upgrade(request: Request, env: Env, url: URL): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') { return errorResponse(426, 'websocket-only'); }
    const accountId = url.searchParams.get('a') ?? '';
    if (!isAccountId(accountId)) { return errorResponse(400, 'invalid'); }
    return account(env, accountId).fetch(new Request(internalRequest('/ws'), request));
}

/** The game mod's map art calls */
const MAP_ART_CALLS: Readonly<Record<string, (request: Request, env: Env) => Promise<Response>>> = {
    'POST /map-art': reportMapArt,
    'POST /map-art/piece': reportMapArtPiece,
    'POST /map-art/seen': reportMapArtSeen,
    'POST /map-art/bundles': reportMapArtBundles,
    'POST /map-art/groups': moveMapArtToGroup,
};

/**
 * Answer a map art call: the mod's reports, removing a larger picture, and the groups made by hand
 * @param request - Request
 * @param env - Bindings
 * @param pathname - Its path
 * @returns The answer, or undefined for a call that isn't map art's
 */
function routeMapArt(request: Request, env: Env, pathname: string): Promise<Response> | undefined {
    const report = MAP_ART_CALLS[`${request.method} ${pathname}`];
    if (report) { return report(request, env); }
    if (request.method !== 'DELETE') { return undefined; }
    const group = /^\/map-art\/groups\/(?<id>[\w-]{8,32})$/u.exec(pathname)?.groups?.['id'];
    if (group !== undefined) { return ungroupMapArtGroup(request, env, group); }
    const pieceKey = /^\/map-art\/piece\/(?<key>[0-9a-f]{64})$/u.exec(pathname)?.groups?.['key'];
    return pieceKey === undefined ? undefined : removeMapArtPiece(request, env, pieceKey);
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
    const { pathname } = url;
    const call = `${request.method} ${pathname}`;
    if (call === 'GET /ws') { return upgrade(request, env, url); }
    if (call === 'POST /accounts') { return createAccount(request, env); }
    if (call === 'POST /pairing') { return createPairingCode(request, env); }
    if (call === 'POST /pairing/claim') { return claimPairingCode(request, env); }
    if (call === 'POST /shops') { return reportShop(request, env); }
    const mapArt = routeMapArt(request, env, pathname);
    if (mapArt) { return mapArt; }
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
