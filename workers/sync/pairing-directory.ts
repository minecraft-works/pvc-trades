/**
 * The pairing directory (ADR-045): one Durable Object that maps pairing codes
 * to accounts. Only the sync Worker reaches it.
 *
 * @module workers/sync/pairing-directory
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { isAccountId, normalizePairingCode } from '../../src/contracts/sync-tokens.js';
import { randomPairingCode, sha256Hex } from './crypto.js';
import { errorResponse, jsonResponse, readJson } from './http.js';
import { PairingStore } from './pairing-store.js';
import type { DurableObjectState } from './runtime.js';

/** The name of the one directory object */
export const PAIRING_DIRECTORY_NAME = 'directory';

/**
 * A string field of a parsed JSON body
 * @param body - Parsed body
 * @param field - Field name
 * @returns The field's value, or undefined when missing or not a string
 */
function stringField(body: { readonly value: unknown } | undefined, field: string): string | undefined {
    const value: unknown = typeof body?.value === 'object' && body.value !== null ? Reflect.get(body.value, field) : undefined;
    return typeof value === 'string' ? value : undefined;
}

/** The pairing directory's Durable Object */
export class PairingDirectory {
    readonly #store: PairingStore;

    /**
     * Open the directory's SQL storage
     * @param state - The object's state
     * @param _env - The Worker's bindings (unused)
     */
    constructor(state: DurableObjectState, _env: unknown) {
        this.#store = new PairingStore(state.storage.sql, () => Date.now());
    }

    /**
     * Handle a request from the Worker
     * @param request - `POST /create` `{ accountId }` → `{ code, expiresAt }`, or `POST /claim` `{ code }` → `{ accountId }`
     * (429 while the wrong claims of all callers are past their budget)
     * @returns Response
     */
    async fetch(request: Request): Promise<Response> {
        const { pathname } = new URL(request.url);
        if (request.method !== 'POST') { return errorResponse(405, 'method'); }
        const body = await readJson(request);
        if (pathname === '/create') {
            const accountId = stringField(body, 'accountId');
            if (accountId === undefined || !isAccountId(accountId)) { return errorResponse(400, 'invalid'); }
            const code = randomPairingCode();
            const expiresAt = Date.now() + SYNC_LIMITS.PAIRING_CODE_TTL_MS;
            this.#store.add(accountId, await sha256Hex(code), expiresAt);
            return jsonResponse(201, { code, expiresAt });
        }
        if (pathname === '/claim') {
            const code = normalizePairingCode(stringField(body, 'code') ?? '');
            if (code === undefined) { return errorResponse(404, 'unknown-code'); }
            const result = this.#store.claim(await sha256Hex(code));
            if (result.status === 'locked') { return errorResponse(429, 'rate-limited'); }
            return result.status === 'claimed' ? jsonResponse(200, { accountId: result.accountId }) : errorResponse(404, 'unknown-code');
        }
        return errorResponse(404, 'not-found');
    }
}
