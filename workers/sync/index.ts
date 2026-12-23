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
 * - `POST /map-art/groups` `{ maps, to }` (a trusted account's token) → 204: puts maps in a group
 *   made by hand for the page's Similar order, or back to the automatic grouping (without `to`);
 *   `DELETE /map-art/groups/<id>` → 204: ungroups it (map-art-groups.ts, ADR-049 section 15)
 * - `POST /map-art/stacks` `{ photos, to }` (a trusted account's token) → 204: stacks photos by
 *   hand, sets them apart (`to: "apart"`), or gives them back to the automatic stacks of near
 *   copies (without `to`; map-art-stacks.ts, ADR-049 section 17)
 * - `POST /map-art/seen` (a game mod's token) → 204: item frames where pictures and pieces sent
 *   before hang (map-art-places.ts); 202 pending as for shops
 * - `POST /map-art/bundles` (a game mod's token) → 204: the bundles of maps a listed shop's trade
 *   window offers, and how many maps each holds (map-art-bundles.ts); 202 pending as for shops
 * - `POST /collectables` (a game mod's token) → 204: the server's own items seen in the game, where
 *   a hung one is (ADR-057 section 6, collectables.ts); 202 pending as for shops
 * - `GET /ws?a=<account id>` → WebSocket; the token comes in the first message
 * Tokens travel in `Authorization: Bearer`, never in a URL (Workers Logs keep URLs).
 *
 * Route files: routes/pairing.ts, routes/devices.ts, routes/shops.ts,
 * routes/map-art.ts, routes/collectables.ts, routes/ws.ts; who is calling (tokens, rate limits):
 * routes/callers.ts. This file holds the route table, origins and CORS.
 *
 * Deploy: `cd workers/sync && npx wrangler deploy`
 */

import { allowedOrigin, error } from '../shared/http.js';
import { createRouter } from '../shared/router.js';
import type { Env } from './env.js';
import { emptyResponse } from './http.js';
import { COLLECTABLES_ROUTES } from './routes/collectables.js';
import { DEVICE_ROUTES } from './routes/devices.js';
import { MAP_ART_ROUTES } from './routes/map-art.js';
import { PAIRING_ROUTES } from './routes/pairing.js';
import { SHOP_ROUTES } from './routes/shops.js';
import { WS_ROUTES } from './routes/ws.js';

export type { Env } from './env.js';
export { PairingDirectory } from './pairing-directory.js';
export { ShopReports } from './shop-reports.js';
export { SyncAccount } from './sync-account.js';

const notFound = (): Response => error(404, 'not-found');

/** Every route; a path no route has, or has with another method, is 404 `not-found` */
const route = createRouter<Env>([
    ...WS_ROUTES,
    ...PAIRING_ROUTES,
    ...SHOP_ROUTES,
    ...MAP_ART_ROUTES,
    ...COLLECTABLES_ROUTES,
    ...DEVICE_ROUTES,
], { notFound, methodNotAllowed: notFound });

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
        const hasOrigin = request.headers.has('Origin');
        const origin = allowedOrigin(request, env.ALLOWED_ORIGINS);
        if (hasOrigin && origin === undefined) { return error(403, 'origin'); }
        if (request.method === 'OPTIONS') { return origin === undefined ? emptyResponse(204) : withCors(emptyResponse(204), origin); }
        let response: Response;
        try {
            response = await route(request, env);
        } catch (error_) {
            console.error('Sync request failed:', error_);
            response = error(500, 'internal');
        }
        // The WebSocket handshake answer goes back untouched (copying it would lose the socket)
        return response.status === 101 || origin === undefined ? response : withCors(response, origin);
    },
};
