import { afterEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants.js';
import { isOptedOut, shouldCollect } from './consent.js';

const ALLOWED = { optOut: false, doNotTrack: false, globalPrivacyControl: false, random: 0.1, sampleRate: 0.25 };

describe('shouldCollect', () => {
    test('reports errors always and vitals for the sampled share of views', () => {
        expect(shouldCollect({ ...ALLOWED, random: 0 })).toEqual({ errors: true, vitals: true });
        expect(shouldCollect({ ...ALLOWED, random: 0.249 })).toEqual({ errors: true, vitals: true });
        expect(shouldCollect({ ...ALLOWED, random: 0.25 })).toEqual({ errors: true, vitals: false });
        expect(shouldCollect({ ...ALLOWED, random: 0.99 })).toEqual({ errors: true, vitals: false });
    });

    test.each([
        ['opt-out', { optOut: true }],
        ['Do Not Track', { doNotTrack: true }],
        ['Global Privacy Control', { globalPrivacyControl: true }],
    ])('reports nothing with %s, even on a sampled view', (_name, signal) => {
        expect(shouldCollect({ ...ALLOWED, random: 0, ...signal })).toEqual({ errors: false, vitals: false });
    });

    test('a sample rate of 1 reports vitals on every view and 0 on none', () => {
        expect(shouldCollect({ ...ALLOWED, random: 0.999, sampleRate: 1 }).vitals).toBe(true);
        expect(shouldCollect({ ...ALLOWED, random: 0, sampleRate: 0 }).vitals).toBe(false);
    });
});

describe('isOptedOut', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test.each([
        ['off', true],
        ['on', false],
        [null, false],
    ])('a stored %s means opted out: %s', (stored, expected) => {
        const getItem = vi.fn(() => stored);
        vi.stubGlobal('localStorage', { getItem });

        expect(isOptedOut()).toBe(expected);
        expect(getItem).toHaveBeenCalledWith(STORAGE_KEYS.TELEMETRY);
    });

    test('is false when storage is not available', () => {
        vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); } });

        expect(isOptedOut()).toBe(false);
    });
});
