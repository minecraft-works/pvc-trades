import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createVisibilityPoller, type VisibilitySource } from './visibility-poller.js';

/**
 * Document stand-in whose visibility the test controls
 * @returns Fake document
 */
function createFakeDocument(): VisibilitySource & { setVisibility: (state: DocumentVisibilityState) => void; listenerCount: () => number } {
    const listeners = new Set<() => void>();
    let visibilityState: DocumentVisibilityState = 'visible';
    return {
        get visibilityState() { return visibilityState; },
        addEventListener: (_type, listener) => { listeners.add(listener); },
        removeEventListener: (_type, listener) => { listeners.delete(listener); },
        setVisibility(state) {
            visibilityState = state;
            for (const listener of listeners) { listener(); }
        },
        listenerCount: () => listeners.size,
    };
}

/**
 * A poll that stays in flight until the test settles it
 * @returns Poll function, the signals it was called with, and a way to settle it
 */
function createDeferredRun(): { run: (signal: AbortSignal) => Promise<void>; calls: AbortSignal[]; settle: () => void } {
    const calls: AbortSignal[] = [];
    const gate = new EventTarget();
    return {
        calls,
        run(signal) {
            calls.push(signal);
            return new Promise<void>(done => { gate.addEventListener('settle', () => { done(); }, { once: true }); });
        },
        settle() { gate.dispatchEvent(new Event('settle')); },
    };
}

describe('createVisibilityPoller', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    test('polls once per interval while visible, not at start', async () => {
        const run = vi.fn();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: createFakeDocument() });
        poller.start();
        expect(run).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(3000);
        expect(run).toHaveBeenCalledTimes(3);
        poller.stop();
    });

    test('starting twice does not schedule twice', async () => {
        const run = vi.fn();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: createFakeDocument() });
        poller.start();
        poller.start();
        await vi.advanceTimersByTimeAsync(2000);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('pauses while hidden and polls at once when visible again', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: fakeDocument });
        poller.start();
        fakeDocument.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(5000);
        expect(run).not.toHaveBeenCalled();

        fakeDocument.setVisibility('visible');
        expect(run).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('does not schedule when started while hidden', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        fakeDocument.setVisibility('hidden');
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: fakeDocument });
        poller.start();
        await vi.advanceTimersByTimeAsync(3000);
        expect(run).not.toHaveBeenCalled();
        poller.stop();
    });

    test('skips ticks while a poll is in flight', async () => {
        const deferred = createDeferredRun();
        const poller = createVisibilityPoller({ intervalMs: 1000, run: deferred.run, document: createFakeDocument() });
        poller.start();
        await vi.advanceTimersByTimeAsync(3500);
        expect(deferred.calls).toHaveLength(1);

        deferred.settle();
        await vi.advanceTimersByTimeAsync(1000);
        expect(deferred.calls).toHaveLength(2);
        poller.stop();
    });

    test('pollNow returns the running poll instead of starting another', async () => {
        const deferred = createDeferredRun();
        const poller = createVisibilityPoller({ intervalMs: 1000, run: deferred.run, document: createFakeDocument() });
        const first = poller.pollNow();
        const second = poller.pollNow();
        expect(second).toBe(first);
        expect(deferred.calls).toHaveLength(1);
        deferred.settle();
        await first;
        void poller.pollNow();
        expect(deferred.calls).toHaveLength(2);
    });

    test('stop aborts the running poll, ends the schedule and the visibility listener', async () => {
        const deferred = createDeferredRun();
        const fakeDocument = createFakeDocument();
        const poller = createVisibilityPoller({ intervalMs: 1000, run: deferred.run, document: fakeDocument });
        poller.start();
        expect(fakeDocument.listenerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(1000);
        poller.stop();

        expect(deferred.calls[0]?.aborted).toBe(true);
        expect(fakeDocument.listenerCount()).toBe(0);
        fakeDocument.setVisibility('hidden');
        fakeDocument.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(5000);
        expect(deferred.calls).toHaveLength(1);
    });

    test('a new poll can start right after stop, even if the aborted one never settles', () => {
        const deferred = createDeferredRun();
        const poller = createVisibilityPoller({ intervalMs: 1000, run: deferred.run, document: createFakeDocument() });
        void poller.pollNow();
        poller.stop();
        void poller.pollNow();
        expect(deferred.calls).toHaveLength(2);
        expect(deferred.calls[1]?.aborted).toBe(false);
    });

    test('aborts a poll that takes longer than the timeout, so the next one can run', async () => {
        const deferred = createDeferredRun();
        const run = (signal: AbortSignal): Promise<void> => {
            const pending = deferred.run(signal);
            signal.addEventListener('abort', deferred.settle);
            return pending;
        };
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: createFakeDocument(), timeoutMs: 1500 });
        poller.start();
        await vi.advanceTimersByTimeAsync(1000);
        await vi.advanceTimersByTimeAsync(1500);
        expect(deferred.calls[0]?.aborted).toBe(true);
        await vi.advanceTimersByTimeAsync(500);
        expect(deferred.calls).toHaveLength(2);
        poller.stop();
    });

    test('a failing poll does not stop the schedule', async () => {
        const run = vi.fn(() => Promise.reject(new Error('offline')));
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: createFakeDocument() });
        poller.start();
        await vi.advanceTimersByTimeAsync(2000);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('polls at the hidden interval while hidden, and at the normal one when visible again', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, hiddenIntervalMs: 5000, document: fakeDocument });
        poller.start();
        fakeDocument.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(4999);
        expect(run).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(5001);
        expect(run).toHaveBeenCalledTimes(2);

        fakeDocument.setVisibility('visible');
        expect(run).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(1000);
        expect(run).toHaveBeenCalledTimes(4);
        poller.stop();
    });

    test('polls at the hidden interval when started while hidden', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        fakeDocument.setVisibility('hidden');
        const poller = createVisibilityPoller({ run, intervalMs: 1000, hiddenIntervalMs: 3000, document: fakeDocument });
        poller.start();
        await vi.advanceTimersByTimeAsync(3000);
        expect(run).toHaveBeenCalledTimes(1);
        poller.stop();
    });

    test('setHiddenIntervalMs starts and stops polling while hidden at once', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: fakeDocument });
        poller.start();
        fakeDocument.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(5000);
        expect(run).not.toHaveBeenCalled();

        poller.setHiddenIntervalMs(2000);
        await vi.advanceTimersByTimeAsync(4000);
        expect(run).toHaveBeenCalledTimes(2);

        poller.setHiddenIntervalMs(undefined);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('setHiddenIntervalMs leaves the visible schedule and a stopped poller alone', async () => {
        const run = vi.fn();
        const fakeDocument = createFakeDocument();
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: fakeDocument });
        poller.start();
        await vi.advanceTimersByTimeAsync(500);
        poller.setHiddenIntervalMs(5000);
        await vi.advanceTimersByTimeAsync(500);
        expect(run).toHaveBeenCalledTimes(1);

        poller.stop();
        fakeDocument.setVisibility('hidden');
        poller.setHiddenIntervalMs(100);
        await vi.advanceTimersByTimeAsync(1000);
        expect(run).toHaveBeenCalledTimes(1);

        poller.start();
        await vi.advanceTimersByTimeAsync(100);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('a poll that throws synchronously does not block the next one', async () => {
        const run = vi.fn(() => { throw new Error('boom'); });
        const poller = createVisibilityPoller({ run, intervalMs: 1000, document: createFakeDocument() });
        await poller.pollNow();
        await poller.pollNow();
        expect(run).toHaveBeenCalledTimes(2);
    });
});
