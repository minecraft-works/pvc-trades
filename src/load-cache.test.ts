import { describe, expect, it } from 'vitest';

import { LoadCache } from './load-cache.js';

describe('LoadCache', () => {
    it('loads a key once and shares the load', async () => {
        const cache = new LoadCache<string>();
        let calls = 0;
        const load = (): Promise<string> => {
            calls += 1;
            return Promise.resolve('index');
        };
        const [first, second] = await Promise.all([cache.load('a', load), cache.load('a', load)]);
        expect([first, second, await cache.load('a', load)]).toEqual(['index', 'index', 'index']);
        expect(calls).toBe(1);
    });

    it('forgets a load that gave nothing or threw, so the next call tries again', async () => {
        const cache = new LoadCache<string>();
        expect(await cache.load('a', () => Promise.resolve(undefined))).toBeUndefined();
        expect(cache.loaded('a')).toBeUndefined();
        expect(await cache.load('a', () => Promise.reject(new Error('offline')))).toBeUndefined();
        expect(await cache.load('a', () => Promise.resolve('back online'))).toBe('back online');
    });

    it('keeps a value put in while a failing load was under way', async () => {
        const cache = new LoadCache<string>();
        const failing = cache.load('a', () => Promise.resolve(undefined));
        cache.put('a', 'changed here');
        await failing;
        expect(await cache.loaded('a')).toBe('changed here');
    });

    it('keeps keys apart', async () => {
        const cache = new LoadCache<string>();
        await cache.load('a', () => Promise.resolve('one'));
        expect(await cache.load('b', () => Promise.resolve('two'))).toBe('two');
        expect(await cache.loaded('a')).toBe('one');
    });

    it('hands a key\'s value to who waits for it once a load succeeds, after failures too', async () => {
        const cache = new LoadCache<string>();
        await cache.load('a', () => Promise.resolve(undefined));
        const waited = cache.whenLoaded('a');
        await cache.load('a', () => Promise.reject(new Error('offline')));
        await cache.load('a', () => Promise.resolve('loaded by the view'));
        expect(await waited).toBe('loaded by the view');
        expect(await cache.whenLoaded('a')).toBe('loaded by the view');
    });

    it('hands a value put in to who waits, and waits past a load under way that fails', async () => {
        const cache = new LoadCache<string>();
        let fail: (() => void) | undefined;
        const failing = cache.load('a', () => new Promise<undefined>((resolve) => { fail = () => { resolve(undefined); }; }));
        const waited = cache.whenLoaded('a');
        fail?.();
        await failing;
        cache.put('a', 'changed here');
        expect(await waited).toBe('changed here');
    });
});
