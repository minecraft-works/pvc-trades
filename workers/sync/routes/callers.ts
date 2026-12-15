/**
 * Who is calling the sync Worker: the Durable Objects a request goes to, the
 * rate limits per IP address and account, and the account and device kind
 * behind a game report's token.
 *
 * @module workers/sync/routes/callers
 */

import * as v from 'valibot';

import { splitToken } from '../../../src/contracts/sync-tokens.js';
import { error } from '../../shared/http.js';
import { clientNetwork } from '../client-network.js';
import type { Env } from '../env.js';
import { bearerToken, internalRequest } from '../http.js';
import { PAIRING_DIRECTORY_NAME } from '../pairing-directory.js';
import type { DurableObjectStub, RateLimiter } from '../runtime.js';
import { trustedAccounts } from '../shop-reports.js';

/** What an account object answers for a token: the device and its kind */
const AuthSchema = v.object({ deviceId: v.string(), kind: v.picklist(['web', 'mod']) });

/**
 * The object of an account
 * @param env - Bindings
 * @param accountId - Account id
 * @returns Stub
 */
export function accountObject(env: Env, accountId: string): DurableObjectStub {
    return env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName(accountId));
}

/**
 * The pairing directory
 * @param env - Bindings
 * @returns Stub
 */
export function pairingDirectory(env: Env): DurableObjectStub {
    return env.PAIRING.get(env.PAIRING.idFromName(PAIRING_DIRECTORY_NAME));
}

/**
 * Whether a caller made too many requests of a kind; a failing limiter refuses (fail closed)
 * @param limiter - The limiter
 * @param key - What is counted, e.g. `account:<IP address>`
 * @returns True to refuse
 */
export async function isRateLimited(limiter: RateLimiter, key: string): Promise<boolean> {
    try {
        const { success } = await limiter.limit({ key });
        return !success;
    } catch (error_) {
        console.warn('Rate limiter failed, refusing:', error_);
        return true;
    }
}

/**
 * The rate limiter's key for a kind of request from the caller's network: its IPv4
 * address, or its IPv6 /64, so one host can't rotate addresses around the limit
 * @param request - Request
 * @param kind - What is limited
 * @returns Key, e.g. `claim:203.0.113.7` or `claim:2001:db8:0:1::/64`
 */
export function ipKey(request: Request, kind: string): string {
    return `${kind}:${clientNetwork(request.headers.get('CF-Connecting-IP') ?? 'unknown')}`;
}

/**
 * Check a device's token with its account object
 * @param request - Request with the token
 * @param env - Bindings
 * @returns The account id and the object's `/auth` answer, or 401
 */
export async function authenticate(request: Request, env: Env): Promise<Response | { readonly accountId: string; readonly auth: Response }> {
    const token = bearerToken(request) ?? '';
    const parts = splitToken(token);
    if (!parts) { return error(401, 'unauthorized'); }
    const auth = await accountObject(env, parts.accountId).fetch(internalRequest('/auth', { headers: { Authorization: `Bearer ${token}` } }));
    return auth.ok ? { accountId: parts.accountId, auth } : error(401, 'unauthorized');
}

/** The account of an accepted report, and the kind of device that sent it */
export interface Reporter {
    readonly accountId: string;
    readonly kind: 'web' | 'mod';
}

/** The kind of report and its limiter, which counts per account and per IP address */
export interface ReportLimit {
    /** What is limited (`shop`, `map-art`) */
    readonly kind: string;
    readonly limiter: RateLimiter;
    /** A browser of a trusted account may send it too (arranging map art by hand) */
    readonly trustedBrowsers?: boolean;
}

/**
 * The account of a game mod's report, within its kind's rate limit
 * @param request - Request with the token
 * @param env - Bindings
 * @param limit - The kind of report and its limiter
 * @returns The account and its device's kind, or the answer for a bad token (401), a browser's (403) or too many reports (429)
 */
export async function gameReporter(request: Request, env: Env, limit: ReportLimit): Promise<Reporter | Response> {
    const caller = await authenticate(request, env);
    if (caller instanceof Response) { return caller; }
    const { accountId } = caller;
    const device = v.safeParse(AuthSchema, await caller.auth.json());
    if (!device.success) { return error(500, 'internal'); }
    // A device says its own kind, so this keeps browsers out but proves no game: rate limits and trusted accounts bound the rest
    const browserAllowed = limit.trustedBrowsers === true && trustedAccounts(env).has(accountId);
    if (device.output.kind !== 'mod' && !browserAllowed) { return error(403, 'mod-only'); }
    if (await isRateLimited(limit.limiter, `${limit.kind}:${accountId}`) || await isRateLimited(limit.limiter, ipKey(request, limit.kind))) {
        return error(429, 'rate-limited');
    }
    return { accountId, kind: device.output.kind };
}
