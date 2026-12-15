/**
 * A device's own account (ADR-045): `GET /devices`, `DELETE /devices/<id>`
 * and `DELETE /account`, passed with the device's token to its account's
 * object, which checks the token.
 *
 * @module workers/sync/routes/devices
 */

import { splitToken } from '../../../src/contracts/sync-tokens.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { Env } from '../env.js';
import { bearerToken, internalRequest } from '../http.js';
import { accountObject } from './callers.js';

/**
 * Pass a request with the device's token to its account object, at the same path
 * @param request - Request
 * @param env - Bindings
 * @returns The object's answer; 401 for a token that isn't one
 */
async function forwardWithToken(request: Request, env: Env): Promise<Response> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return error(401, 'unauthorized'); }
    const { pathname } = new URL(request.url);
    return accountObject(env, parts.accountId).fetch(internalRequest(pathname, { method: request.method, headers: { Authorization: `Bearer ${token}` } }));
}

/** The routes of a device's own account */
export const DEVICE_ROUTES: readonly Route<Env>[] = [
    { method: 'GET', path: '/devices', handle: forwardWithToken },
    { method: 'DELETE', path: /\/devices\/[\w-]{1,32}/u, handle: forwardWithToken },
    { method: 'DELETE', path: '/account', handle: forwardWithToken },
];
