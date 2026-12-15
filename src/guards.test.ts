import { describe, expect, test } from 'vitest';

import * as g from './guards.js';

/**
 * A guard that throws, which none of guards.ts does
 * @returns Never
 */
function throwingGuard(): never {
    throw new TypeError('unexpected');
}

describe('guards', () => {
    test('primitives accept only their type; numbers reject NaN', () => {
        expect(g.validate(g.string, 'a')).toBe('a');
        expect(g.validate(g.string, 1)).toBeUndefined();
        expect(g.validate(g.number, 0)).toBe(0);
        expect(g.validate(g.number, Number.NaN)).toBeUndefined();
        expect(g.validate(g.number, '1')).toBeUndefined();
        expect(g.validate(g.boolean, false)).toBe(false);
        expect(g.validate(g.boolean, 0)).toBeUndefined();
    });

    test.each([
        ['nonEmptyString', g.nonEmptyString, ['a'], ['']],
        ['positiveNumber', g.positiveNumber, [0.5], [0, -1]],
        ['positiveInteger', g.positiveInteger, [1, 60_000], [0, 1.5, Number.POSITIVE_INFINITY]],
        ['nonNegativeInteger', g.nonNegativeInteger, [0, 3], [-1, 0.5]],
    ] as const)('%s', (_name, guard: g.Guard<unknown>, valid: readonly unknown[], invalid: readonly unknown[]) => {
        for (const value of valid) { expect(g.validate(guard, value)).toBe(value); }
        for (const value of invalid) { expect(g.validate(guard, value)).toBeUndefined(); }
    });

    test('url trims an absolute URL and rejects a relative one', () => {
        expect(g.validate(g.url, ' https://example.com/maps ')).toBe('https://example.com/maps');
        expect(g.validate(g.url, 'maps/tiles')).toBeUndefined();
        expect(g.validate(g.url, 42)).toBeUndefined();
    });

    test('url works in browsers without URL.canParse (Safari 16, Chrome before 120)', () => {
        const descriptor = Object.getOwnPropertyDescriptor(URL, 'canParse');
        Reflect.deleteProperty(URL, 'canParse');
        try {
            expect('canParse' in URL).toBe(false);
            expect(g.validate(g.url, ' https://example.com/maps ')).toBe('https://example.com/maps');
            expect(g.validate(g.url, 'maps/tiles')).toBeUndefined();
        } finally {
            if (descriptor) { Object.defineProperty(URL, 'canParse', descriptor); }
        }
    });

    test('validate never throws: a guard that throws means invalid data', () => {
        expect(g.validate(throwingGuard, 'a')).toBeUndefined();
    });

    test('optional passes undefined through, or its fallback', () => {
        expect(g.validate(g.object({ a: g.optional(g.string) }), {})).toEqual({});
        expect(g.validate(g.object({ a: g.optional(g.number, 5) }), {})).toEqual({ a: 5 });
        expect(g.validate(g.object({ a: g.optional(g.number, 5) }), { a: 'x' })).toBeUndefined();
    });

    test('array checks every item', () => {
        expect(g.validate(g.array(g.string), ['a', 'b'])).toEqual(['a', 'b']);
        expect(g.validate(g.array(g.string), ['a', 1])).toBeUndefined();
        expect(g.validate(g.array(g.string), { 0: 'a' })).toBeUndefined();
    });

    test('record checks every value and never copies a prototype key', () => {
        const input: unknown = JSON.parse('{"a": 1, "__proto__": {"polluted": true}}');
        const output = g.validate(g.record(g.number), input);
        expect(output).toEqual({ a: 1 });
        expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
        expect(g.validate(g.record(g.number), { a: 'x' })).toBeUndefined();
        expect(g.validate(g.record(g.number), [1])).toBeUndefined();
    });

    test('object keeps only its keys and rejects arrays, null and a missing key', () => {
        const guard = g.object({ a: g.string });
        expect(g.validate(guard, { a: 'x', b: 1 })).toEqual({ a: 'x' });
        expect(g.validate(guard, {})).toBeUndefined();
        expect(g.validate(guard, null)).toBeUndefined();
        expect(g.validate(g.object({ length: g.number }), [1])).toBeUndefined();
    });

    test('looseObject keeps unknown keys, with its own keys validated', () => {
        const guard = g.looseObject({ name: g.optional(g.string, ''), url: g.url });
        const input: unknown = JSON.parse('{"url": " https://example.com ", "extra": [1], "__proto__": {"polluted": true}}');
        const output = g.validate(guard, input);
        expect(output).toEqual({ name: '', url: 'https://example.com', extra: [1] });
        expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
        expect(g.validate(guard, { url: 'nope' })).toBeUndefined();
    });
});
