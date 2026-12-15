import { describe, expect, test } from 'vitest';

import { PWA_SHOW_DATE_AFTER_MS, PWA_STORED_AT_HEADER } from '../constants/pwa.js';
import { formatDataTime, freshnessText, getValidator, storedTime } from './data-source.js';

const NOW = Date.UTC(2026, 10, 30, 14, 5);

describe('storedTime', () => {
    test('a response without the stored-at header is fresh', () => {
        expect(storedTime(new Headers({ ETag: '"a"' }), NOW)).toBeUndefined();
    });

    test('the stored copy comes with the time it was stored', () => {
        expect(storedTime(new Headers({ [PWA_STORED_AT_HEADER]: String(NOW - 60_000) }), NOW)).toEqual(new Date(NOW - 60_000));
    });

    test('a broken time is not a stored copy, a time in the future is now', () => {
        expect(storedTime(new Headers({ [PWA_STORED_AT_HEADER]: 'soon' }), NOW)).toBeUndefined();
        expect(storedTime(new Headers({ [PWA_STORED_AT_HEADER]: '0' }), NOW)).toBeUndefined();
        expect(storedTime(new Headers({ [PWA_STORED_AT_HEADER]: String(NOW + 5000) }), NOW)).toEqual(new Date(NOW));
    });
});

describe('formatDataTime', () => {
    test('shows only the time within a day, and the date as well after that', () => {
        const recent = new Date(NOW - 3_600_000);
        const old = new Date(NOW - PWA_SHOW_DATE_AFTER_MS);
        const time = (date: Readonly<Date>): string => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        expect(formatDataTime(recent, NOW, 'en-GB')).toBe(time(recent));
        const withDate = formatDataTime(old, NOW, 'en-GB');
        expect(withDate).toContain('Nov');
        expect(withDate).toContain(time(old));
    });
});

describe('freshnessText', () => {
    test('says whether the data is fresh, a refresh failed, or the app is offline', () => {
        expect(freshnessText('fresh', '14:05')).toBe('Shop data updated 14:05');
        expect(freshnessText('stale', '14:05')).toBe('Shop data from 14:05 · refresh failed, retrying');
        expect(freshnessText('offline', '14:05')).toBe('Offline · shop data from 14:05');
    });
});

describe('getValidator', () => {
    test('prefers the ETag, falls back to Last-Modified, and is undefined without either', () => {
        expect(getValidator(new Headers({ ETag: '"a"', 'Last-Modified': 'Mon' }))).toBe('etag:"a"');
        expect(getValidator(new Headers({ 'Last-Modified': 'Mon' }))).toBe('last-modified:Mon');
        expect(getValidator(new Headers())).toBeUndefined();
    });

    test('a weak ETag is the same version as the strong one', () => {
        expect(getValidator(new Headers({ ETag: 'W/"a"' }))).toBe(getValidator(new Headers({ ETag: '"a"' })));
    });
});
