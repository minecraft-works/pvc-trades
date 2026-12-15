import { afterEach, describe, expect, test, vi } from 'vitest';

import * as g from '../guards.js';
import { fetchSettingsFile } from './settings-file.js';

const NAMES = g.array(g.string);

/**
 * Answer `fetch` with a response
 * @param response - What the response's `ok`, `status` and `json()` give
 * @param response.ok - Whether the request succeeded
 * @param response.status - HTTP status
 * @param response.body - The JSON body
 */
function answer(response: { readonly ok: boolean; readonly status?: number; readonly body?: unknown }): void {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ...response, json: () => Promise.resolve(response.body) })));
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('fetchSettingsFile', () => {
    test('gives the validated content of the file', async () => {
        answer({ ok: true, body: ['Diamond Block'] });

        await expect(fetchSettingsFile('core_currencies.json', NAMES)).resolves.toEqual(['Diamond Block']);
        expect(fetch).toHaveBeenCalledWith('core_currencies.json');
    });

    test('gives nothing, with a warning naming the file, when it is invalid, missing or unreachable', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });

        answer({ ok: true, body: ['Diamond Block', 9] });
        await expect(fetchSettingsFile('core_currencies.json', NAMES)).resolves.toBeUndefined();
        answer({ ok: false, status: 404 });
        await expect(fetchSettingsFile('core_currencies.json', NAMES)).resolves.toBeUndefined();
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
        await expect(fetchSettingsFile('core_currencies.json', NAMES)).resolves.toBeUndefined();

        expect(warn).toHaveBeenCalledTimes(3);
        expect(warn).toHaveBeenNthCalledWith(2, expect.stringContaining('core_currencies.json'), 404);
    });
});
