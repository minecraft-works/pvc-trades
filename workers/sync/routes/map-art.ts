/**
 * Map art from the game and the website (ADR-049, docs/map-art.md): the
 * mod's reports (`POST /map-art`, `/map-art/piece`, `/map-art/seen`,
 * `/map-art/bundles`) into the history Worker's D1, and a trusted account's
 * edits by hand (a piece laid out or removed, groups for the Similar order,
 * stacks of near copies).
 * Map art requests share one limit: 30 a minute per account and IP address.
 *
 * @module workers/sync/routes/map-art
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from '../../../src/contracts/limits.js';
import { MapArtBundlesSchema, MapArtGroupMoveSchema, MapArtPieceSchema, MapArtReportSchema, MapArtSeenSchema, MapArtStackMoveSchema } from '../../../src/contracts/map-art-reports.js';
import type { D1Database } from '../../history/d1.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { Env } from '../env.js';
import { emptyResponse, jsonResponse, readJson } from '../http.js';
import { storeMapArtBundles } from '../map-art-bundles.js';
import { moveMapArtGroup, ungroupMapArt } from '../map-art-groups.js';
import { hideMapArtPiece, storeMapArtPiece } from '../map-art-pieces.js';
import { storeMapArtSeen } from '../map-art-places.js';
import { storeMapArt } from '../map-art-reports.js';
import { moveMapArtStack } from '../map-art-stacks.js';
import { trustedAccounts } from '../shop-reports.js';
import { gameReporter, type Reporter } from './callers.js';

/** A map art request that passed its checks: the database and who sent it */
interface MapArtCall {
    readonly database: D1Database;
    readonly reporter: Reporter;
    readonly trusted: ReadonlySet<string>;
}

/**
 * The checks every map art request passes: the database is bound, a mod's token (or a trusted
 * account's browser where allowed), within the limit
 * @param request - Request with a token
 * @param env - Bindings
 * @param trustedBrowsers - A trusted account's browser may send it too
 * @returns The call, or the answer that refuses it (503, 401, 403, 429)
 */
async function mapArtCall(request: Request, env: Env, trustedBrowsers = false): Promise<MapArtCall | Response> {
    if (!env.HISTORY_DB) { return error(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER, trustedBrowsers });
    if (reporter instanceof Response) { return reporter; }
    return { reporter, database: env.HISTORY_DB, trusted: trustedAccounts(env) };
}

/**
 * A request body checked against its schema
 * @param request - Request
 * @param schema - The body's schema
 * @param maxBytes - Largest body
 * @returns The body, or undefined when it is too large or not valid
 */
async function readReport<S extends v.GenericSchema>(request: Request, schema: S, maxBytes: number): Promise<v.InferOutput<S> | undefined> {
    const body = await readJson(request, maxBytes);
    const parsed = v.safeParse(schema, body?.value);
    return parsed.success ? parsed.output : undefined;
}

/**
 * 202 pending for an account not trusted, else 204
 * @param outcome - What storing the report came to
 * @returns The answer
 */
function reportAnswer(outcome: 'published' | 'pending'): Response {
    return outcome === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/**
 * `POST /map-art`: a picture a game mod saw
 * @param request - Request with a mod's token and the picture
 * @param env - Bindings
 * @returns 204 published, 202 pending; 400 for an invalid report or picture; else as {@link mapArtCall}
 */
async function reportMapArt(request: Request, env: Env): Promise<Response> {
    const call = await mapArtCall(request, env);
    if (call instanceof Response) { return call; }
    const report = await readReport(request, MapArtReportSchema, SYNC_LIMITS.MAX_MAP_ART_BYTES);
    if (!report) { return error(400, 'invalid'); }
    const outcome = await storeMapArt(call.database, { report, by: call.reporter.accountId, trusted: call.trusted, now: Date.now() });
    return outcome === 'invalid' ? error(400, 'invalid') : reportAnswer(outcome);
}

/**
 * `POST /map-art/piece`: a larger picture, the layout of pictures sent before; from a mod, or laid out by hand
 * @param request - Request with a token and the piece
 * @param env - Bindings
 * @returns 204, 202, 409 `missing-pictures` with the hashes to send first; else as `POST /map-art`
 */
async function reportMapArtPiece(request: Request, env: Env): Promise<Response> {
    const call = await mapArtCall(request, env, true);
    if (call instanceof Response) { return call; }
    const piece = await readReport(request, MapArtPieceSchema, SYNC_LIMITS.MAX_MAP_ART_BYTES);
    if (!piece) { return error(400, 'invalid'); }
    const { accountId, kind } = call.reporter;
    const outcome = await storeMapArtPiece(call.database, { piece, by: accountId, byHand: kind === 'web', trusted: call.trusted, now: Date.now() });
    if (outcome.status === 'missing') { return jsonResponse(409, { error: 'missing-pictures', missing: outcome.missing }); }
    return reportAnswer(outcome.status);
}

/**
 * `POST /map-art/seen`: item frames where pictures and pieces sent before hang (ADR-049 section 10)
 * @param request - Request with a mod's token and the places
 * @param env - Bindings
 * @returns 204, 202; else as `POST /map-art`
 */
async function reportMapArtSeen(request: Request, env: Env): Promise<Response> {
    const call = await mapArtCall(request, env);
    if (call instanceof Response) { return call; }
    const seen = await readReport(request, MapArtSeenSchema, SYNC_LIMITS.MAX_MESSAGE_BYTES);
    if (!seen) { return error(400, 'invalid'); }
    return reportAnswer(await storeMapArtSeen(call.database, { seen, by: call.reporter.accountId, trusted: call.trusted, now: Date.now() }));
}

/**
 * `POST /map-art/bundles`: the bundles of maps a listed shop's trade window offers (ADR-049 section 13)
 * @param request - Request with a mod's token, the shop's place and its bundles
 * @param env - Bindings
 * @returns 204, 202; else as `POST /map-art`
 */
async function reportMapArtBundles(request: Request, env: Env): Promise<Response> {
    const call = await mapArtCall(request, env);
    if (call instanceof Response) { return call; }
    const report = await readReport(request, MapArtBundlesSchema, SYNC_LIMITS.MAX_MESSAGE_BYTES);
    if (!report) { return error(400, 'invalid'); }
    return reportAnswer(await storeMapArtBundles(call.database, { report, by: call.reporter.accountId, trusted: call.trusted, now: Date.now() }));
}

/**
 * An edit by hand: only a trusted account, from its browser or its mod
 * @param request - Request with a token
 * @param env - Bindings
 * @returns The database and the account, or the answer that refuses it (403 `not-trusted`; else as {@link mapArtCall})
 */
async function trustedEdit(request: Request, env: Env): Promise<Response | { readonly database: D1Database; readonly by: string }> {
    const call = await mapArtCall(request, env, true);
    if (call instanceof Response) { return call; }
    const by = call.reporter.accountId;
    return call.trusted.has(by) ? { database: call.database, by } : error(403, 'not-trusted');
}

/**
 * `DELETE /map-art/piece/<key>`: take a larger picture off the website (a wrong wall, a layout arranged badly).
 * It stays removed when a mod reports the wall again; a layout saved by hand brings it back
 * @param request - Request with a token
 * @param env - Bindings
 * @param parameters - The piece's `key`
 * @returns 204, 404 for a piece the database doesn't have; else as {@link trustedEdit}
 */
async function removeMapArtPiece(request: Request, env: Env, parameters: Readonly<Record<string, string | undefined>>): Promise<Response> {
    const edit = await trustedEdit(request, env);
    if (edit instanceof Response) { return edit; }
    const removed = await hideMapArtPiece(edit.database, { key: parameters['key'] ?? '', by: edit.by, now: Date.now() });
    return removed ? emptyResponse(204) : error(404, 'not-found');
}

/**
 * `POST /map-art/groups` `{ maps, to }`: put maps in a group made by hand for the Similar order, or back to
 * the automatic grouping (ADR-049 section 15)
 * @param request - Request with a token and the move
 * @param env - Bindings
 * @returns 204; 400 for an invalid body; else as {@link trustedEdit}
 */
async function moveMapArtToGroup(request: Request, env: Env): Promise<Response> {
    const edit = await trustedEdit(request, env);
    if (edit instanceof Response) { return edit; }
    const move = await readReport(request, MapArtGroupMoveSchema, SYNC_LIMITS.MAX_GROUP_BYTES);
    if (!move) { return error(400, 'invalid'); }
    await moveMapArtGroup(edit.database, { move, by: edit.by, now: Date.now() });
    return emptyResponse(204);
}

/**
 * `DELETE /map-art/groups/<id>`: its maps go back to the automatic grouping
 * @param request - Request with a token
 * @param env - Bindings
 * @param parameters - The group's `id`
 * @returns 204, 404 for a group the database doesn't have; else as {@link trustedEdit}
 */
async function ungroupMapArtGroup(request: Request, env: Env, parameters: Readonly<Record<string, string | undefined>>): Promise<Response> {
    const edit = await trustedEdit(request, env);
    if (edit instanceof Response) { return edit; }
    const ungrouped = await ungroupMapArt(edit.database, { by: edit.by, id: parameters['id'] ?? '', now: Date.now() });
    return ungrouped ? emptyResponse(204) : error(404, 'not-found');
}

/**
 * `POST /map-art/stacks` `{ photos, to }`: stack photos by hand, set them apart, or give them back to the
 * automatic stacks of near copies (ADR-049 section 17)
 * @param request - Request with a token and the move
 * @param env - Bindings
 * @returns 204; 400 for an invalid body; else as {@link trustedEdit}
 */
async function moveMapArtToStack(request: Request, env: Env): Promise<Response> {
    const edit = await trustedEdit(request, env);
    if (edit instanceof Response) { return edit; }
    const move = await readReport(request, MapArtStackMoveSchema, SYNC_LIMITS.MAX_STACK_BYTES);
    if (!move) { return error(400, 'invalid'); }
    await moveMapArtStack(edit.database, { move, by: edit.by, now: Date.now() });
    return emptyResponse(204);
}

/** The map art routes */
export const MAP_ART_ROUTES: readonly Route<Env>[] = [
    { method: 'POST', path: '/map-art', handle: reportMapArt },
    { method: 'POST', path: '/map-art/piece', handle: reportMapArtPiece },
    { method: 'POST', path: '/map-art/seen', handle: reportMapArtSeen },
    { method: 'POST', path: '/map-art/bundles', handle: reportMapArtBundles },
    { method: 'POST', path: '/map-art/groups', handle: moveMapArtToGroup },
    { method: 'POST', path: '/map-art/stacks', handle: moveMapArtToStack },
    { method: 'DELETE', path: /\/map-art\/groups\/(?<id>[\w-]{8,32})/u, handle: ungroupMapArtGroup },
    { method: 'DELETE', path: /\/map-art\/piece\/(?<key>[\da-f]{64})/u, handle: removeMapArtPiece },
];
