import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createNavSession, sessionPart, sessionTimeout } from './nav-session.js';

describe('sessionPart', () => {
    test('is one part through a navigation and a new one in the next', () => {
        const shown = sessionPart((): { shop: string | undefined } => ({ shop: undefined }));
        const first = createNavSession();
        shown(first).shop = '50,50';
        expect(shown(first).shop).toBe('50,50');
        expect(shown(createNavSession()).shop).toBeUndefined();
    });
});

describe('sessionTimeout', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    test('runs within the navigation, never after it ended', () => {
        const session = createNavSession();
        const run = vi.fn();
        sessionTimeout(session, run, 1000);
        sessionTimeout(session, run, 3000);
        vi.advanceTimersByTime(1000);
        expect(run).toHaveBeenCalledTimes(1);
        session.end();
        vi.advanceTimersByTime(5000);
        expect(run).toHaveBeenCalledTimes(1);
        sessionTimeout(session, run, 0);
        vi.advanceTimersByTime(1);
        expect(run).toHaveBeenCalledTimes(1);
    });

    test('is cancelled on its own', () => {
        const run = vi.fn();
        const cancel = sessionTimeout(createNavSession(), run, 1000);
        cancel();
        vi.advanceTimersByTime(2000);
        expect(run).not.toHaveBeenCalled();
    });
});
