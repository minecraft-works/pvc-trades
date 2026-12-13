/**
 * The devices' WebSocket (ADR-045, docs/sync-protocol.md "WebSocket"):
 * `GET /ws?a=<account id>` upgrades and goes to the account's object; the
 * token comes in the first message, never in the URL.
 *
 * @module workers/sync/routes/ws
 */

import { isAccountId } from '../../../src/contracts/sync-tokens.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { Env } from '../env.js';
import { internalRequest } from '../http.js';
import { accountObject } from './callers.js';

/**
 * Pass a WebSocket upgrade to the account's object
 * @param request - `GET /ws?a=<account id>` with `Upgrade: websocket`
 * @param env - Bindings
 * @returns The object's 101; 426 without an upgrade, 400 for an account id that isn't one
 */
async function upgrade(request: Request, env: Env): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') { return error(426, 'websocket-only'); }
    const accountId = new URL(request.url).searchParams.get('a') ?? '';
    if (!isAccountId(accountId)) { return error(400, 'invalid'); }
    return accountObject(env, accountId).fetch(new Request(internalRequest('/ws'), request));
}

/** The WebSocket's route */
export const WS_ROUTES: readonly Route<Env>[] = [
    { method: 'GET', path: '/ws', handle: upgrade },
];
