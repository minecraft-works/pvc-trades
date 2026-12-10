/**
 * The sync Worker's HTTP endpoints (ADR-045): creating an account, pairing
 * codes and the device list. Answers are validated; every failure is a
 * {@link SyncApiError}. Loaded on demand with the rest of sync.
 *
 * @module sync/sync-api
 */

import * as v from 'valibot';

import {
    type DeviceCredentials,
    DeviceCredentialsSchema,
    DeviceListSchema,
    PairingCodeSchema,
    type SyncDevice,
} from './sync-protocol.js';

/** A request that hasn't been answered after this long fails */
const TIMEOUT_MS = 15_000;

/** A failed request: `status` 0 when the Worker could not be reached */
export class SyncApiError extends Error {
    readonly status: number;
    readonly code: string;

    /**
     * Describe a failed request
     * @param status - HTTP status, 0 without an answer
     * @param code - The Worker's error code, e.g. `unknown-code`
     */
    constructor(status: number, code: string) {
        super(`Sync request failed: ${status} ${code}`);
        this.status = status;
        this.code = code;
    }
}

const ErrorBodySchema = v.object({ error: v.string() });

/**
 * Call the Worker
 * @param baseUrl - The Worker's URL (config `syncUrl`)
 * @param path - Path, e.g. `/devices`
 * @param init - Method, token and JSON body
 * @param init.method - HTTP method
 * @param init.token - The device's token
 * @param init.body - Body, sent as JSON
 * @returns The answer's JSON, or undefined for an answer without a body
 */
async function call(baseUrl: string, path: string, init: { method: string; token?: string; body?: unknown }): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (init.token !== undefined) { headers['Authorization'] = `Bearer ${init.token}`; }
    if (init.body !== undefined) { headers['Content-Type'] = 'application/json'; }
    let response: Response;
    try {
        response = await fetch(new URL(path.slice(1), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`), {
            method: init.method,
            headers,
            ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch {
        throw new SyncApiError(0, 'network');
    }
    if (response.status === 204) { return undefined; }
    let body: unknown;
    try {
        body = await response.json();
    } catch {
        body = undefined;
    }
    if (!response.ok) {
        const parsed = v.safeParse(ErrorBodySchema, body);
        throw new SyncApiError(response.status, parsed.success ? parsed.output.error : 'unknown');
    }
    return body;
}

/**
 * Validate an answer
 * @param schema - Expected shape
 * @param body - The answer
 * @returns The answer, typed
 */
function expectBody<T>(schema: v.GenericSchema<unknown, T>, body: unknown): T {
    const parsed = v.safeParse(schema, body);
    if (!parsed.success) { throw new SyncApiError(0, 'invalid-answer'); }
    return parsed.output;
}

/**
 * Create an account with this browser as its first device
 * @param baseUrl - The Worker's URL
 * @param name - The device's name, e.g. "Firefox on Android"
 * @returns The device's token and id
 */
export async function createAccount(baseUrl: string, name: string): Promise<DeviceCredentials> {
    return expectBody(DeviceCredentialsSchema, await call(baseUrl, '/accounts', { method: 'POST', body: { name, kind: 'web' } }));
}

/**
 * Join an account with a pairing code
 * @param baseUrl - The Worker's URL
 * @param code - Normalised code
 * @param name - The device's name
 * @returns The device's token and id; fails with `unknown-code` for a wrong, used or expired code
 */
export async function claimPairingCode(baseUrl: string, code: string, name: string): Promise<DeviceCredentials> {
    return expectBody(DeviceCredentialsSchema, await call(baseUrl, '/pairing/claim', { method: 'POST', body: { code, name, kind: 'web' } }));
}

/**
 * Make a code that lets another device join, valid for five minutes
 * @param baseUrl - The Worker's URL
 * @param token - This device's token
 * @returns Code and when it expires
 */
export async function createPairingCode(baseUrl: string, token: string): Promise<{ code: string; expiresAt: number }> {
    return expectBody(PairingCodeSchema, await call(baseUrl, '/pairing', { method: 'POST', token }));
}

/**
 * The account's devices
 * @param baseUrl - The Worker's URL
 * @param token - This device's token
 * @returns Devices, and this device's id
 */
export async function listDevices(baseUrl: string, token: string): Promise<{ devices: SyncDevice[]; self: string }> {
    return expectBody(DeviceListSchema, await call(baseUrl, '/devices', { method: 'GET', token }));
}

/**
 * Remove a device from the account: its token stops working
 * @param baseUrl - The Worker's URL
 * @param token - This device's token
 * @param deviceId - The device to remove
 */
export async function removeDevice(baseUrl: string, token: string, deviceId: string): Promise<void> {
    await call(baseUrl, `/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE', token });
}

/**
 * Delete the account and everything synced, for every device
 * @param baseUrl - The Worker's URL
 * @param token - This device's token
 */
export async function deleteAccount(baseUrl: string, token: string): Promise<void> {
    await call(baseUrl, '/account', { method: 'DELETE', token });
}
