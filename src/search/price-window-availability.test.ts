import { describe, expect, test } from 'vitest';

import { formatAvailableFrom, windowAvailableFrom } from './price-window-availability.js';

const HOUR = 3600;
const DAY = 24 * HOUR;
/** 2026-12-02 05:00 UTC, when the history started */
const SINCE = Date.UTC(2026, 11, 2, 5) / 1000;
const AMSTERDAM = { locale: 'en-GB', timeZone: 'Europe/Amsterdam' } as const;

describe('windowAvailableFrom', () => {
    test('needs a history as long as the window, counted from its start to the latest snapshot', () => {
        const history = { since: SINCE, to: SINCE + 9 * HOUR };

        expect(windowAvailableFrom(history, '1h')).toBeUndefined();
        expect(windowAvailableFrom(history, '24h')).toBe(SINCE + DAY);
        expect(windowAvailableFrom(history, '7d')).toBe(SINCE + 7 * DAY);
    });

    test('the last hour needs a second snapshot', () => {
        expect(windowAvailableFrom({ since: SINCE, to: SINCE }, '1h')).toBe(SINCE + HOUR);
        expect(windowAvailableFrom({ since: SINCE, to: SINCE + HOUR }, '1h')).toBeUndefined();
    });

    test('opens a window at the snapshot exactly as old as it is', () => {
        expect(windowAvailableFrom({ since: SINCE, to: SINCE + DAY - HOUR }, '24h')).toBe(SINCE + DAY);
        expect(windowAvailableFrom({ since: SINCE, to: SINCE + DAY }, '24h')).toBeUndefined();
        expect(windowAvailableFrom({ since: SINCE, to: SINCE + 30 * DAY }, '7d')).toBeUndefined();
    });

    test('counts every window as available while the history is unknown', () => {
        expect(windowAvailableFrom(undefined, '24h')).toBeUndefined();
        expect(windowAvailableFrom(undefined, '7d')).toBeUndefined();
    });
});

const at = (offsetSeconds: number): number => SINCE + offsetSeconds;

describe('formatAvailableFrom', () => {
    test('says "tomorrow" with the local time for the next calendar day', () => {
        const now = Date.UTC(2026, 11, 2, 13);

        expect(formatAvailableFrom(at(DAY), { ...AMSTERDAM, now })).toBe('from tomorrow 06:00');
    });

    test('says "today" for a later time on the same local day', () => {
        const now = Date.UTC(2026, 11, 3, 1);

        expect(formatAvailableFrom(at(DAY), { ...AMSTERDAM, now })).toBe('from today 06:00');
    });

    test('reads the calendar day in the user\'s time zone, not UTC', () => {
        // 00:30 on 3 Dec in Amsterdam is still 2 Dec in UTC
        const now = Date.UTC(2026, 11, 2, 23, 30);

        expect(formatAvailableFrom(at(DAY), { ...AMSTERDAM, now })).toBe('from today 06:00');
        expect(formatAvailableFrom(at(DAY), { now, locale: 'en-GB', timeZone: 'UTC' })).toBe('from tomorrow 05:00');
    });

    test('gives the date from two days on, in the user\'s locale', () => {
        const now = Date.UTC(2026, 11, 2, 13);

        expect(formatAvailableFrom(at(7 * DAY), { ...AMSTERDAM, now })).toBe('from 9 Dec');
        expect(formatAvailableFrom(at(7 * DAY), { now, locale: 'en-US', timeZone: 'Europe/Amsterdam' })).toBe('from Dec 9');
    });

    test('says "soon" once the time has come but the snapshot has not', () => {
        expect(formatAvailableFrom(at(DAY), { ...AMSTERDAM, now: (at(DAY) + 60) * 1000 })).toBe('soon');
    });
});
