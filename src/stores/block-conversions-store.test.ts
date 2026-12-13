import { afterEach, describe, expect, test, vi } from 'vitest';

import { getBlockConversionTable, setBlockConversionTable } from '../valuation/block-conversion-table.js';
import { toBaseUnit } from '../valuation/item-identity.js';
import { blockConversionsStore, loadFixedRatios } from './block-conversions-store.js';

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

const previous = getBlockConversionTable();

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setBlockConversionTable(previous);
});

describe('blockConversionsStore', () => {
    test('loads valid conversions into the table the item identity reads', async () => {
        answer({ ok: true, body: DIAMOND_BLOCK });

        await expect(loadFixedRatios()).resolves.toEqual(DIAMOND_BLOCK);
        expect(blockConversionsStore.get()).toBe(getBlockConversionTable());
        expect(toBaseUnit('Diamond block', 2)).toEqual({ name: 'Diamond', amount: 18 });
    });

    test('keeps what it had when the file is invalid, missing or unreachable', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });
        blockConversionsStore.set(DIAMOND_BLOCK);

        answer({ ok: true, body: { 'diamond block': { base: 'diamond', multiplier: -1 } } });
        await expect(blockConversionsStore.load()).resolves.toBe(DIAMOND_BLOCK);
        answer({ ok: false });
        await expect(blockConversionsStore.load()).resolves.toBe(DIAMOND_BLOCK);
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
        await expect(blockConversionsStore.load()).resolves.toBe(DIAMOND_BLOCK);
    });
});
