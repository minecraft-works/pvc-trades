import { afterEach, describe, expect, test, vi } from 'vitest';

import { coreBlocksStore, loadBaseItems } from './core-blocks-store.js';

/**
 * Answer `fetch` with a response
 * @param response - What the response's `ok` and `json()` give
 * @param response.ok - Whether the request succeeded
 * @param response.body - The JSON body
 */
function answer(response: { readonly ok: boolean; readonly body?: unknown }): void {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: response.ok, json: () => Promise.resolve(response.body) })));
}

const previous = coreBlocksStore.get();

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    coreBlocksStore.set(previous);
});

describe('coreBlocksStore', () => {
    test('loads a list of block names', async () => {
        answer({ ok: true, body: ['Netherite Ingot', 'Diamond Block'] });

        await expect(loadBaseItems()).resolves.toEqual(['Netherite Ingot', 'Diamond Block']);
        expect(coreBlocksStore.get()).toEqual(['Netherite Ingot', 'Diamond Block']);
    });

    test('keeps what it had when the file is not a list of names, missing or unreachable', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });
        const blocks = ['Diamond'];
        coreBlocksStore.set(blocks);

        answer({ ok: true, body: ['Diamond Block', 9] });
        await expect(coreBlocksStore.load()).resolves.toBe(blocks);
        answer({ ok: true, body: { blocks: [] } });
        await expect(coreBlocksStore.load()).resolves.toBe(blocks);
        answer({ ok: false });
        await expect(coreBlocksStore.load()).resolves.toBe(blocks);
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
        await expect(coreBlocksStore.load()).resolves.toBe(blocks);
    });
});
