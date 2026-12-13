/**
 * New accounts and pairing (ADR-045, docs/sync-protocol.md "Pairing the mod"):
 * `POST /accounts`, `POST /pairing` and `POST /pairing/claim`. Account
 * creation and code claims are limited per IP address; the pairing directory
 * also refuses every claim for a while once everyone together sent too many
 * wrong codes.
 *
 * @module workers/sync/routes/pairing
 */

import * as v from 'valibot';

import { DeviceRegistrationSchema } from '../../../src/contracts/sync-devices.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import { ACCOUNT_ID_BYTES, randomBase64Url } from '../crypto.js';
import type { Env } from '../env.js';
import { internalRequest, jsonResponse, readJson } from '../http.js';
import { accountObject, authenticate, ipKey, isRateLimited, pairingDirectory } from './callers.js';

/** What an account object answers for a new device */
const NewDeviceSchema = v.object({ deviceId: v.string(), secret: v.string() });

/** What the directory answers for a claimed code */
const ClaimSchema = v.object({ accountId: v.string() });

/**
 * The account object's answer for a new device, as the device's credentials
 * @param response - Answer of `/init` or `/register`
 * @param accountId - Account id
 * @returns 201 `{ token, deviceId }`, or the object's error
 */
async function credentials(response: Response, accountId: string): Promise<Response> {
    if (response.status !== 201) { return response; }
    const parsed = v.safeParse(NewDeviceSchema, await response.json());
    if (!parsed.success) { return error(500, 'internal'); }
    return jsonResponse(201, { token: `${accountId}.${parsed.output.secret}`, deviceId: parsed.output.deviceId });
}

/**
 * `POST /accounts` `{ name, kind }`: a new account with this device
 * @param request - Request
 * @param env - Bindings
 * @returns 201 `{ token, deviceId }`; 400, 429
 */
async function createAccount(request: Request, env: Env): Promise<Response> {
    if (await isRateLimited(env.RATE_LIMITER, ipKey(request, 'account'))) { return error(429, 'rate-limited'); }
    const body = await readJson(request);
    const registration = v.safeParse(DeviceRegistrationSchema, body?.value);
    if (!registration.success) { return error(400, 'invalid'); }
    const accountId = randomBase64Url(ACCOUNT_ID_BYTES);
    const { name, kind } = registration.output;
    const response = await accountObject(env, accountId).fetch(internalRequest('/init', {
        method: 'POST',
        body: JSON.stringify({ accountId, name, kind }),
    }));
    return credentials(response, accountId);
}

/**
 * `POST /pairing` with a token: a code another device joins the account with
 * @param request - Request
 * @param env - Bindings
 * @returns 201 `{ code, expiresAt }`; 401
 */
async function createPairingCode(request: Request, env: Env): Promise<Response> {
    const caller = await authenticate(request, env);
    if (caller instanceof Response) { return caller; }
    return pairingDirectory(env).fetch(internalRequest('/create', { method: 'POST', body: JSON.stringify({ accountId: caller.accountId }) }));
}

/**
 * `POST /pairing/claim` `{ code, name, kind }`: join the account of a code
 * @param request - Request
 * @param env - Bindings
 * @returns 201 `{ token, deviceId }`; 400, 404 `unknown-code`, 409 `limit`, 429
 */
async function claimPairingCode(request: Request, env: Env): Promise<Response> {
    if (await isRateLimited(env.RATE_LIMITER, ipKey(request, 'claim'))) { return error(429, 'rate-limited'); }
    const body = await readJson(request);
    const registration = v.safeParse(DeviceRegistrationSchema, body?.value);
    if (!registration.success || registration.output.code === undefined) { return error(400, 'invalid'); }
    const { name, kind, code } = registration.output;
    const claim = await pairingDirectory(env).fetch(internalRequest('/claim', { method: 'POST', body: JSON.stringify({ code }) }));
    // 429 `rate-limited`: too many wrong codes from everyone this window (pairing-store.ts)
    if (claim.status === 429) { return claim; }
    if (!claim.ok) { return error(404, 'unknown-code'); }
    const parsed = v.safeParse(ClaimSchema, await claim.json());
    if (!parsed.success) { return error(500, 'internal'); }
    const { accountId } = parsed.output;
    const response = await accountObject(env, accountId).fetch(internalRequest('/register', { method: 'POST', body: JSON.stringify({ name, kind }) }));
    return credentials(response, accountId);
}

/** The routes of new accounts and pairing */
export const PAIRING_ROUTES: readonly Route<Env>[] = [
    { method: 'POST', path: '/accounts', handle: createAccount },
    { method: 'POST', path: '/pairing', handle: createPairingCode },
    { method: 'POST', path: '/pairing/claim', handle: claimPairingCode },
];
