import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createVisibilityPoller, type VisibilityDocument } from './visibility-poller.js';

const INTERVAL_MS = 1000;

/**
 * A document stand-in whose visibility the test controls
 * @returns Fake document with a visibility setter and a listener count
 */
function createFakeDocument(): VisibilityDocument & { setHidden: (hidden: boolean) => void; listenerCount: () => number } {
    const target = new EventTarget();
    let hidden = false;
    let listeners = 0;
    return {
        get hidden() { return hidden; },
        addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
            listeners++;
            target.addEventListener(type, listener);
        },
        removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
            listeners--;
            target.removeEventListener(type, listener);
        },
        setHidden: (value: boolean) => {
            hidden = value;
            target.dispatchEvent(new Event('visibilitychange'));
        },
        listenerCount: () => listeners,
    };
}

/**
 * A task that stays in progress until the test finishes it
 * @returns The task, its call count and a function that finishes the latest call
 */
function createDeferredTask(): { run: () => Promise<void>; calls: () => number; finish: () => void } {
    const resolvers: (() => void)[] = [];
    return {
        run: () => new Promise<void>((resolve) => { resolvers.push(resolve); }),
        calls: () => resolvers.length,
        finish: () => { for (const resolve of resolvers) { resolve(); } },
    };
}

describe('createVisibilityPoller', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    test('runs once per interval after start, not right away', async () => {
        const run = vi.fn();
        const poller = createVisibilityPoller({ run, intervalMs: INTERVAL_MS, document: createFakeDocument() });
        poller.start();
        expect(run).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(run).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);
        expect(run).toHaveBeenCalledTimes(3);
        poller.stop();
    });

    test('never runs concurrently: a slow run delays the next instead of overlapping it', async () => {
        const task = createDeferredTask();
        const poller = createVisibilityPoller({ intervalMs: INTERVAL_MS, run: task.run, document: createFakeDocument() });
        poller.start();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(task.calls()).toBe(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 5);
        expect(task.calls()).toBe(1);
        task.finish();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(task.calls()).toBe(2);
        poller.stop();
    });

    test('pollNow joins the run in progress', async () => {
        const task = createDeferredTask();
        const poller = createVisibilityPoller({ intervalMs: INTERVAL_MS, run: task.run, document: createFakeDocument() });
        const first = poller.pollNow();
        const second = poller.pollNow();
        expect(second).toBe(first);
        expect(task.calls()).toBe(1);
        task.finish();
        await first;
    });

    test('pollNow before start runs once without starting the interval', async () => {
        const run = vi.fn();
        const poller = createVisibilityPoller({ run, intervalMs: INTERVAL_MS, document: createFakeDocument() });
        await poller.pollNow();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);
        expect(run).toHaveBeenCalledTimes(1);
    });

    test('pauses while hidden and runs once right away when visible again', async () => {
        const run = vi.fn();
        const document = createFakeDocument();
        const poller = createVisibilityPoller({ run, document, intervalMs: INTERVAL_MS });
        poller.start();
        document.setHidden(true);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 5);
        expect(run).not.toHaveBeenCalled();
        document.setHidden(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(run).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('a failing run does not stop polling', async () => {
        const run = vi.fn(() => Promise.reject(new Error('offline')));
        const poller = createVisibilityPoller({ run, intervalMs: INTERVAL_MS, document: createFakeDocument() });
        poller.start();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);
        expect(run).toHaveBeenCalledTimes(2);
        poller.stop();
    });

    test('stop cancels the next run, ignores visibility and removes its listener', async () => {
        const run = vi.fn();
        const document = createFakeDocument();
        const poller = createVisibilityPoller({ run, document, intervalMs: INTERVAL_MS });
        poller.start();
        poller.start();
        expect(document.listenerCount()).toBe(1);
        poller.stop();
        document.setHidden(true);
        document.setHidden(false);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);
        expect(run).not.toHaveBeenCalled();
        expect(document.listenerCount()).toBe(0);
    });

    test('a run in progress when stopped schedules nothing afterwards', async () => {
        const task = createDeferredTask();
        const poller = createVisibilityPoller({ intervalMs: INTERVAL_MS, run: task.run, document: createFakeDocument() });
        poller.start();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        poller.stop();
        task.finish();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);
        expect(task.calls()).toBe(1);
    });
});
