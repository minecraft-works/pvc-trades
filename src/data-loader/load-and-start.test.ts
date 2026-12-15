import { describe, expect, test, vi } from 'vitest';

import { loadAndStart } from './load-and-start.js';

const MODULE = { name: 'refresh' };

describe('loadAndStart', () => {
    test('loads once and starts once, with the first arguments given', async () => {
        const load = vi.fn(() => Promise.resolve(MODULE));
        const start = vi.fn();
        const use = loadAndStart(load, start);

        await expect(use()).resolves.toBe(MODULE);
        expect(start).not.toHaveBeenCalled();
        await use('initial');
        await use('later');
        await use();

        expect(load).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledWith(MODULE, 'initial');
    });

    test('after a failed load, the next call loads again and starts with the arguments given earlier', async () => {
        const load = vi.fn<() => Promise<typeof MODULE>>()
            .mockRejectedValueOnce(new Error('chunk failed'))
            .mockResolvedValue(MODULE);
        const start = vi.fn();
        const use = loadAndStart(load, start);

        await expect(use('initial')).rejects.toThrow('chunk failed');
        expect(start).not.toHaveBeenCalled();
        // e.g. back online: a call without arguments
        await expect(use()).resolves.toBe(MODULE);

        expect(load).toHaveBeenCalledTimes(2);
        expect(start).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledWith(MODULE, 'initial');
    });

    test('overlapping calls share one load and start once', async () => {
        const load = vi.fn(() => Promise.resolve(MODULE));
        const start = vi.fn();
        const use = loadAndStart(load, start);

        await Promise.all([use('initial'), use(), use('other')]);

        expect(load).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledWith(MODULE, 'initial');
    });
});
