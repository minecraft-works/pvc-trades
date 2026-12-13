import { afterEach, describe, expect, test, vi } from 'vitest';

import { blockConversionsStore } from './block-conversions-store.js';

const DIAMOND_BLOCK = { 'diamond block': { base: 'diamond', multiplier: 9 } };

/**
 * Answer `fetch` with a response
 * @param response - What the response's `ok` and `json()` give
 * @param response.ok - Whether the request succeeded
 * @param response.body - The JSON body
 */
function answer(response: { readonly ok: boolean; readonly body?: unknown }): void {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: response.ok, json: () => Promise.resolve(response.body) })));
}

const previous = blockConversionsStore.get();

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    blockConversionsStore.set(previous);
});

describe('blockConversionsStore', () => {
    test('loads valid conversions', async () => {
        answer({ ok: true, body: DIAMOND_BLOCK });

        await expect(blockConversionsStore.load()).resolves.toEqual(DIAMOND_BLOCK);
        expect(blockConversionsStore.get()).toEqual(DIAMOND_BLOCK);
    });

    test('keeps what it had when the file is invalid', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });
        blockConversionsStore.set(DIAMOND_BLOCK);

        answer({ ok: true, body: { 'diamond block': { base: 'diamond', multiplier: -1 } } });
        await expect(blockConversionsStore.load()).resolves.toBe(DIAMOND_BLOCK);
    });
});
