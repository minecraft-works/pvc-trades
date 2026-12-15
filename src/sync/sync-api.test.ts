import { afterEach, describe, expect, test, vi } from 'vitest';

import { claimPairingCode, createAccount, deleteAccount, listDevices, removeDevice, SyncApiError } from './sync-api.js';

const BASE = 'https://pvc-sync.test';
const CREDENTIALS = { token: `${'A'.repeat(22)}.${'s'.repeat(43)}`, deviceId: 'laptop' };

/**
 * Answer every fetch with this, and record the requests
 * @param answer - Makes the answer, or the error to throw
 * @returns The requests made
 */
function serve(answer: () => Response | Error): Request[] {
    const requests: Request[] = [];
    vi.stubGlobal('fetch', (input: URL, init: RequestInit) => {
        requests.push(new Request(input, init));
        const made = answer();
        return made instanceof Error ? Promise.reject(made) : Promise.resolve(made);
    });
    return requests;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('requests', () => {
    test('send JSON to the path under the Worker\'s URL, with or without a trailing slash', async () => {
        const requests = serve(() => Response.json(CREDENTIALS, { status: 201 }));

        expect(await createAccount(`${BASE}/base/`, 'Firefox on Android')).toEqual(CREDENTIALS);
        await claimPairingCode(`${BASE}/base`, 'ABCDEFGH', 'Phone');

        expect(requests.map(request => [request.method, request.url, request.headers.get('Content-Type')])).toEqual([
            ['POST', `${BASE}/base/accounts`, 'application/json'],
            ['POST', `${BASE}/base/pairing/claim`, 'application/json'],
        ]);
        expect(await requests[0]?.json()).toEqual({ name: 'Firefox on Android', kind: 'web' });
        expect(await requests[1]?.json()).toEqual({ code: 'ABCDEFGH', name: 'Phone', kind: 'web' });
    });

    test('carry the token in Authorization, and a device id escaped in the path', async () => {
        const requests = serve(() => new Response(undefined, { status: 204 }));

        await removeDevice(BASE, 'tok', 'a/b');
        await deleteAccount(BASE, 'tok');

        expect(requests.map(request => [request.method, request.url, request.headers.get('Authorization')])).toEqual([
            ['DELETE', `${BASE}/devices/a%2Fb`, 'Bearer tok'],
            ['DELETE', `${BASE}/account`, 'Bearer tok'],
        ]);
    });
});

describe('failures', () => {
    test('an error answer is its status and the Worker\'s code', async () => {
        serve(() => Response.json({ error: 'unknown-code' }, { status: 404 }));

        await expect(claimPairingCode(BASE, 'ABCDEFGH', 'Phone')).rejects.toEqual(new SyncApiError(404, 'unknown-code'));
    });

    test('an error answer without a code is unknown', async () => {
        serve(() => new Response('Bad gateway', { status: 502 }));

        await expect(listDevices(BASE, 'tok')).rejects.toMatchObject({ status: 502, code: 'unknown' });
    });

    test('no answer is status 0', async () => {
        serve(() => new TypeError('Failed to fetch'));

        await expect(listDevices(BASE, 'tok')).rejects.toMatchObject({ status: 0, code: 'network' });
    });

    test('an answer that isn\'t what was asked for is invalid', async () => {
        serve(() => Response.json({ devices: 'none' }));

        await expect(listDevices(BASE, 'tok')).rejects.toMatchObject({ status: 0, code: 'invalid-answer' });
    });
});
