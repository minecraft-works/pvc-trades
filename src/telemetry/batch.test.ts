import { describe, expect, test } from 'vitest';

import { RUM, RUM_BUFFER } from '../constants/thresholds.js';
import { type BatchContext, buildBatch, collectUrl, scrubMessage, scrubSource, type VitalEvent } from './batch.js';
import type { RawError } from './error-buffer.js';

const ORIGIN = 'https://minecraft-works.github.io';
const CONTEXT: BatchContext = { build: 'a1b2c3d', device: 'm', connection: '4g', navigation: 'navigate', origin: ORIGIN };
const OWN_STACK = `Error: boom\n    at f (${ORIGIN}/pvc-trades/assets/index-Ab12.js?v=3#x:1:2345)\n    at g (${ORIGIN}/pvc-trades/assets/index-Ab12.js:7:8)`;

interface ParsedBatch { v: number; b: string; d: string; c?: string; nav?: string; e: Record<string, unknown>[] }

function parse(json: string | undefined): ParsedBatch {
    expect(json).toBeDefined();
    return JSON.parse(json ?? '{}') as ParsedBatch;
}

describe('scrubMessage', () => {
    test.each([
        ["Cannot read properties of undefined (reading 'Diamond Sword')", 'Cannot read properties of undefined (reading …)'],
        ['Unknown item "Notch\'s Apple" in cart', 'Unknown item … in cart'],
        ['Bad value `steve_1234`', 'Bad value …'],
        ['Failed to fetch https://a.test/data.json?owner=Steve&q=emerald#cart=abc', 'Failed to fetch data.json…'],
        ['Failed to load https://a.test/maps/tiles/1_2.png (offline)', 'Failed to load 1_2.png (offline)'],
        ['Unclosed quote \'secretitem and more', 'Unclosed quote …'],
        ['  many\n\nlines\tand   spaces  ', 'many lines and spaces'],
    ])('%s', (message, expected) => {
        expect(scrubMessage(message)).toBe(expected);
    });

    test.each([
        // V8: quotes inside the quoted JSON text
        ['Unexpected token \']\', "[{"owner":"Notch","item":"Elytra"},]" is not valid JSON', ['Notch', 'Elytra']],
        ['Expected \',\' or \'}\' after property value in JSON: {"owner":"Notch","item":"Elytra"', ['Notch', 'Elytra']],
        // Firefox: apostrophes in words, double-quoted property names
        ['can\'t access property "Elytra", Notch is undefined and "Steve" too', ['Elytra', 'Steve']],
        ['"Notch" is not a function (near "...Elytra...")', ['Notch', 'Elytra']],
        ["Cannot find 'Steve's Shop' of 'Notch' in cart", ['Steve', 'Notch', 'Shop']],
    ])('leaves no quoted name of %s', (message, names) => {
        const scrubbed = scrubMessage(message);

        for (const name of names) {
            expect(scrubbed).not.toContain(name);
        }
    });

    test('does not take an apostrophe inside a word for a quote', () => {
        expect(scrubMessage("can't access property 'name', x is undefined")).toBe("can't access property …, x is undefined");
    });

    test('keeps at most MAX_MESSAGE_CHARS characters', () => {
        expect(scrubMessage('x'.repeat(1000))).toHaveLength(RUM.MAX_MESSAGE_CHARS);
    });
});

describe('scrubSource', () => {
    test('keeps the file name, line and column of the first own frame, without path or query', () => {
        expect(scrubSource(OWN_STACK, ORIGIN)).toBe('index-Ab12.js:1:2345');
    });

    test('skips foreign frames before an own one', () => {
        const stack = `Error\n at a (chrome-extension://abc/inject.js:1:1)\n at b (https://cdn.test/lib.js:2:2)\n at c (${ORIGIN}/app/main.js:3:4)`;

        expect(scrubSource(stack, ORIGIN)).toBe('main.js:3:4');
    });

    test('handles a file:line:col position with a port in the host', () => {
        expect(scrubSource('http://localhost:5173/pvc-trades/src/main.ts:12:3', 'http://localhost:5173')).toBe('main.ts:12:3');
    });

    test('is undefined when every frame is foreign', () => {
        expect(scrubSource('Error\n at a (chrome-extension://abc/inject.js:1:1)\n at b (https://cdn.test/lib.js:2:2)', ORIGIN)).toBeUndefined();
    });

    test('is empty when there is no position at all', () => {
        expect(scrubSource('', ORIGIN)).toBe('');
        expect(scrubSource('Error: boom\n    at <anonymous>', ORIGIN)).toBe('');
    });
});

describe('collectUrl', () => {
    test.each(['https://w.test', 'https://w.test/'])('%s', (base) => {
        expect(collectUrl(base)).toBe('https://w.test/collect');
    });
});

describe('buildBatch', () => {
    const vital: VitalEvent = { n: 'INP', v: 183.6, r: 'ni' };
    const error: RawError = { k: 'rejection', m: "Cannot read 'Steve'", src: OWN_STACK };

    test('has the documented shape', () => {
        const batch = parse(buildBatch(CONTEXT, { vitals: [vital], errors: [error] }));

        expect(batch).toEqual({
            v: 1,
            b: 'a1b2c3d',
            d: 'm',
            c: '4g',
            nav: 'navigate',
            e: [
                { t: 'vital', n: 'INP', v: 184, r: 'ni' },
                { t: 'err', k: 'rejection', m: 'Cannot read …', src: 'index-Ab12.js:1:2345' },
            ],
        });
    });

    test('rounds CLS to three decimals and drops invalid values', () => {
        const batch = parse(buildBatch(CONTEXT, {
            vitals: [{ n: 'CLS', v: 0.1234, r: 'g' }, { n: 'LCP', v: Number.NaN, r: 'g' }, { n: 'FCP', v: -5, r: 'g' }],
            errors: [],
        }));

        expect(batch.e).toEqual([{ t: 'vital', n: 'CLS', v: 0.123, r: 'g' }]);
    });

    test('has nothing to send without events', () => {
        expect(buildBatch(CONTEXT, { vitals: [], errors: [] })).toBeUndefined();
        expect(buildBatch(CONTEXT, { vitals: [], errors: [{ k: 'error', m: 'x', src: 'chrome-extension://abc/x.js:1:1' }] })).toBeUndefined();
    });

    test('drops rejections without a position in the app\'s own code, whatever their message says', () => {
        const rejections: RawError[] = [
            { k: 'rejection', m: 'Notch sold Elytra', src: '' },
            { k: 'rejection', m: 'from an extension', src: 'Error\n at x (chrome-extension://abc/inject.js:1:1)' },
        ];

        expect(buildBatch(CONTEXT, { vitals: [], errors: rejections })).toBeUndefined();
    });

    test('drops errors from foreign scripts and duplicates, and caps the counts', () => {
        const errors: RawError[] = [
            { k: 'error', m: 'ext', src: 'chrome-extension://abc/x.js:1:1' },
            error,
            { ...error, m: "Cannot read 'Alex'" },
            ...Array.from({ length: 30 }, (_, index) => ({ k: 'error' as const, m: `e${String(index)}`, src: '' })),
        ];
        const vitals: VitalEvent[] = (['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const).map(n => ({ n, v: 1, r: 'g' }));

        const batch = parse(buildBatch(CONTEXT, { vitals, errors }));

        expect(batch.e.filter(event => event['t'] === 'err').length).toBeLessThanOrEqual(RUM_BUFFER.MAX_ERRORS);
        expect(batch.e.length).toBeLessThanOrEqual(RUM.MAX_EVENTS);
        expect(batch.e.filter(event => event['m'] === 'ext')).toEqual([]);
        expect(batch.e.filter(event => event['m'] === 'Cannot read …')).toHaveLength(1);
    });

    test('leaves out a connection, navigation type or build id that is not on the list', () => {
        const batch = parse(buildBatch(
            { ...CONTEXT, build: 'a b/c', connection: 'wifi', navigation: 'https://x.test/?q=1' },
            { vitals: [vital], errors: [] },
        ));

        expect(batch.b).toBe('unknown');
        expect(batch).not.toHaveProperty('c');
        expect(batch).not.toHaveProperty('nav');
    });

    describe('privacy', () => {
        const hostile: RawError[] = [
            {
                k: 'rejection',
                m: 'Cannot find \'secretitem\' of "SecretPlayer" at https://minecraft-works.github.io/pvc-trades/?buy=secretitem#cart=SECRETHASH',
                src: `Error\n at f (${ORIGIN}/pvc-trades/assets/index-Ab12.js?buy=secretitem#cart=SECRETHASH:1:2)\n at https://web.peacefulvanilla.club/maps/x.js:1:1`,
            },
            { k: 'error', m: 'Not closed \'unclosed SecretPlayer', src: `${ORIGIN}/pvc-trades/assets/index-Ab12.js:9:9` },
        ];
        const json = buildBatch(
            { ...CONTEXT, origin: ORIGIN },
            { vitals: [vital], errors: hostile },
        ) ?? '';

        test('contains nothing of the page address or the names in an error', () => {
            for (const forbidden of ['secretitem', 'SecretPlayer', 'SECRETHASH', 'http', '?', '#', 'pvc-trades/', 'peacefulvanilla']) {
                expect(json).not.toContain(forbidden);
            }
        });

        test('only has the documented fields', () => {
            const batch = parse(json);

            expect(Object.keys(batch).toSorted((a, b) => a.localeCompare(b))).toEqual(['b', 'c', 'd', 'e', 'nav', 'v']);
            for (const event of batch.e) {
                expect(Object.keys(event).toSorted((a, b) => a.localeCompare(b))).toEqual(event['t'] === 'vital' ? ['n', 'r', 't', 'v'] : ['k', 'm', 'src', 't']);
            }
        });
    });
});
