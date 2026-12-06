import { describe, expect, test, vi } from 'vitest';

import { loadOnceKeeping } from './load-once.js';

describe('loadOnceKeeping', () => {
    test('uses the result after the load, then at once without loading again', async () => {
        const load = vi.fn(() => Promise.resolve('module'));
        const lazy = loadOnceKeeping(load);
        const used: string[] = [];

        lazy.use((value) => { used.push(`first ${value}`); }, vi.fn());
        expect(used).toEqual([]);
        expect(lazy.loaded()).toBeUndefined();

        await lazy.load();
        expect(used).toEqual(['first module']);
        lazy.use((value) => { used.push(`second ${value}`); }, vi.fn());
        expect(used).toEqual(['first module', 'second module']);
        expect(lazy.loaded()).toBe('module');
        expect(load).toHaveBeenCalledOnce();
    });

    test('reports a failed load and tries again on the next use', async () => {
        const load = vi.fn<() => Promise<string>>()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce('module');
        const lazy = loadOnceKeeping(load);
        const onError = vi.fn();

        lazy.use(vi.fn(), onError);
        await expect.poll(() => onError.mock.calls.length).toBe(1);
        expect(lazy.loaded()).toBeUndefined();

        await expect(lazy.load()).resolves.toBe('module');
        expect(lazy.loaded()).toBe('module');
    });
});
