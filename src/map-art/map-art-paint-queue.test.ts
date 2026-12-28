import { describe, expect, test, vi } from 'vitest';

import { createPaintQueue } from './map-art-paint-queue.js';

/**
 * Flush pending microtasks and timers
 * @returns Resolves on the next timer turn
 */
const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('createPaintQueue', () => {
    test('limits how many jobs run at the same time and yields before starting the next', async () => {
        const yields: (() => void)[] = [];
        const queue = createPaintQueue({
            concurrency: 2,
            yieldTurn: () => new Promise<void>((resolve) => { yields.push(resolve); }),
        });
        const started: number[] = [];
        const release: (() => void)[] = [];

        for (const index of [0, 1, 2]) {
            queue.enqueue(async () => {
                started.push(index);
                await new Promise<void>((resolve) => { release.push(resolve); });
            });
        }

        await flush();
        expect(started).toEqual([0, 1]);

        release[0]?.();
        await flush();
        // Still waiting for yieldTurn before starting job 2
        expect(started).toEqual([0, 1]);
        expect(yields).toHaveLength(1);

        yields[0]?.();
        await flush();
        expect(started).toEqual([0, 1, 2]);
    });

    test('cancel drops queued jobs, aborts in-flight jobs, and calls onCancel for both', async () => {
        const queue = createPaintQueue({ concurrency: 1, yieldTurn: () => Promise.resolve() });
        const release: (() => void)[] = [];
        let seenSignal: AbortSignal | undefined;
        const cancelled: number[] = [];
        const secondRan = vi.fn<() => Promise<void>>(() => Promise.resolve());

        queue.enqueue(async (signal) => {
            seenSignal = signal;
            await new Promise<void>((resolve) => { release.push(resolve); });
        }, () => { cancelled.push(0); });
        queue.enqueue(secondRan, () => { cancelled.push(1); });

        await flush();
        expect(seenSignal?.aborted).toBe(false);

        queue.cancel();
        expect(seenSignal?.aborted).toBe(true);
        // Queued job is cancelled immediately and never runs
        expect(cancelled).toEqual([1]);
        expect(secondRan).not.toHaveBeenCalled();

        release[0]?.();
        await flush();
        expect(cancelled).toEqual([1, 0]);
        expect(secondRan).not.toHaveBeenCalled();
    });

    test('accepts new jobs with a fresh signal after cancel', async () => {
        const queue = createPaintQueue({ concurrency: 1, yieldTurn: () => Promise.resolve() });
        queue.cancel();

        let aborted: boolean | undefined;
        queue.enqueue((signal) => {
            aborted = signal.aborted;
            return Promise.resolve();
        });

        await flush();
        expect(aborted).toBe(false);
    });
});
