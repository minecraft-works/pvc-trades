import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createModalHistory, type ModalHistorySpec } from './modal-history.js';

/**
 * A browser's history of one tab
 * @returns Its entries, the one shown, and a way to send the popstate of Back and Forward (later, as the browser does)
 */
function fakeBrowser(): { readonly entries: unknown[]; at: () => number; readonly settle: () => void } {
    const entries: unknown[] = [{ view: 'trades' }];
    let index = 0;
    const listeners: (() => void)[] = [];
    const pending: (() => void)[] = [];
    vi.stubGlobal('location', { href: 'https://example.test/pvc-trades/' });
    vi.stubGlobal('addEventListener', (type: string, listener: () => void) => { if (type === 'popstate') { listeners.push(listener); } });
    vi.stubGlobal('history', {
        get state() { return entries[index]; },
        pushState: (state: unknown) => { entries.splice(index + 1, entries.length, state); index++; },
        replaceState: (state: unknown) => { entries[index] = state; },
        back: () => { pending.push(() => { index--; for (const listener of listeners) { listener(); } }); },
        go: (delta: number) => { pending.push(() => { index += delta; for (const listener of listeners) { listener(); } }); },
    });
    return { entries, at: () => index, settle: () => { for (const run of pending.splice(0)) { run(); } } };
}

/**
 * A modal showing a picture, kept under `picture` in its entries
 * @returns How it is kept and shown, and what it shows
 */
function fakeModal(): { readonly spec: ModalHistorySpec<string>; shown: () => string | undefined } {
    let shown: string | undefined;
    return {
        spec: {
            read: (state) => {
                const value: unknown = typeof state === 'object' && state !== null && 'picture' in state ? state.picture : undefined;
                return typeof value === 'string' ? value : undefined;
            },
            write: (state, value) => ({ ...(typeof state === 'object' && state), picture: value }),
            show: (value) => { shown = value; },
            hide: () => { shown = undefined; },
        },
        shown: () => shown,
    };
}

describe('a modal kept in history entries', () => {
    let browser: ReturnType<typeof fakeBrowser>;
    beforeEach(() => { browser = fakeBrowser(); });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('opens with an entry of its own on top of the one it follows; Back closes it, Forward opens it again', () => {
        const modal = fakeModal();
        const entries = createModalHistory(modal.spec);
        entries.open('sunset');
        expect(modal.shown()).toBe('sunset');
        expect(browser.entries).toEqual([{ view: 'trades' }, { view: 'trades', picture: 'sunset' }]);
        history.back();
        browser.settle();
        expect(modal.shown()).toBeUndefined();
        history.go(1);
        browser.settle();
        expect(modal.shown()).toBe('sunset');
    });

    it('closed by the player, ends its entry: one Back, however often Escape is pressed', () => {
        const modal = fakeModal();
        const entries = createModalHistory(modal.spec);
        entries.open('sunset');
        entries.dismiss();
        entries.dismiss();
        browser.settle();
        expect(browser.at()).toBe(0);
        expect(modal.shown()).toBeUndefined();
        // And the next close goes Back again
        entries.open('chess');
        entries.dismiss();
        browser.settle();
        expect(browser.at()).toBe(0);
    });

    it('joined to the entry of the step that shows it, one close undoes the step too', () => {
        const modal = fakeModal();
        const entries = createModalHistory(modal.spec);
        history.pushState({ view: 'map-art', viewBack: 'map' }, '');
        entries.open('chess', true);
        expect(browser.entries).toEqual([{ view: 'trades' }, { view: 'map-art', viewBack: 'map', picture: 'chess' }]);
        entries.dismiss();
        browser.settle();
        expect(browser.at()).toBe(0);
        expect(modal.shown()).toBeUndefined();
    });

    it('notes what it shows in its own entry only, and closes without going Back when the entry is not its own', () => {
        const modal = fakeModal();
        const entries = createModalHistory(modal.spec);
        entries.note('ignored');
        expect(browser.entries).toEqual([{ view: 'trades' }]);
        entries.open('sunset');
        entries.note('chess');
        expect(browser.entries[1]).toEqual({ view: 'trades', picture: 'chess' });
        // A step from the modal (its trades) leaves its entry below; the modal closed with it
        history.pushState({ view: 'trades', search: 'sunset' }, '');
        entries.dismiss();
        browser.settle();
        expect(browser.at()).toBe(2);
    });

    it('shows what the entry shown now says once its code is in (a reload)', () => {
        browser.entries[0] = { view: 'trades', picture: 'garden' };
        const modal = fakeModal();
        createModalHistory(modal.spec).resume();
        expect(modal.shown()).toBe('garden');
    });
});
