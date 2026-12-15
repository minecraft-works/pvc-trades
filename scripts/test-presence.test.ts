import { describe, expect, test } from 'vitest';

import { checkTestPresence, findUntested, isDeclarationOnlyModule } from './test-presence.js';

const neverDeclarationOnly = (): boolean => false;

describe('findUntested', () => {
    test('lists the pure and Worker modules without a test next to them', () => {
        const files = [
            'src/cart/static-route.ts',
            'src/cart/static-route.test.ts',
            'src/cart/cart-route.ts',
            'src/cart/cart-dialog.ts',
            'workers/sync/session.ts',
            'scripts/history/stub-client.ts',
        ];
        expect(findUntested(files, neverDeclarationOnly)).toEqual(['src/cart/cart-route.ts', 'workers/sync/session.ts']);
    });

    test('lets off modules that declare only types and constants', () => {
        expect(findUntested(['workers/history/d1.ts'], file => file.endsWith('d1.ts'))).toEqual([]);
    });
});

describe('checkTestPresence', () => {
    test('passes when every untested module is in the baseline', () => {
        const report = checkTestPresence({ files: ['src/a.ts', 'src/b.ts', 'src/b.test.ts'], baseline: ['src/a.ts'], isDeclarationOnly: neverDeclarationOnly });
        expect(report).toEqual({ missing: [], stale: [] });
    });

    test('fails on a new module without a test', () => {
        const report = checkTestPresence({ files: ['src/a.ts', 'src/new.ts'], baseline: ['src/a.ts'], isDeclarationOnly: neverDeclarationOnly });
        expect(report).toEqual({ missing: ['src/new.ts'], stale: [] });
    });

    test('the baseline only shrinks: an entry that got a test, went, or became a view must go', () => {
        const report = checkTestPresence({
            files: ['src/tested.ts', 'src/tested.test.ts', 'src/list-view.ts'],
            baseline: ['src/tested.ts', 'src/gone.ts', 'src/list-view.ts'],
            isDeclarationOnly: neverDeclarationOnly,
        });
        expect(report).toEqual({ missing: [], stale: ['src/gone.ts', 'src/list-view.ts', 'src/tested.ts'] });
    });
});

describe('isDeclarationOnlyModule', () => {
    test('is true for interfaces, type aliases, declarations and type-only imports and exports', () => {
        const source = [
            '/** A comment */',
            "import type { Trade } from '../types.js';",
            "export type { Item } from '../types.js';",
            'export interface Store { readonly get: (key: string) => Promise<string | undefined>; }',
            'export type Key = string;',
            'declare const BUILD: string;',
        ].join('\n');
        expect(isDeclarationOnlyModule(source)).toBe(true);
        expect(isDeclarationOnlyModule('')).toBe(true);
    });

    test('is true for constants of literal data', () => {
        const source = [
            "import type { SortDirection } from './sort.js';",
            "export const KEYS = { CART: 'cart', LIMITS: [1, -2, 3 * 60 * 1000], NESTED: { ON: true } } as const;",
            "export const ASC = 'asc' as SortDirection;",
            'export const MAX = 256;',
            'const HIDDEN = `plain`;',
        ].join('\n');
        expect(isDeclarationOnlyModule(source)).toBe(true);
    });

    test.each([
        ['a schema (a call)', "import * as v from 'valibot';\nexport const Schema = v.string();"],
        ['a constant naming another value', 'export const LIMIT = OTHER;'],
        ['a constant holding a function', 'export const twice = (value: number): number => value * 2;'],
        ['an object with a method', 'export const API = { get() { return 1; } };'],
        ['an object with a spread', 'export const MORE = { ...BASE };'],
        ['a template with a value', 'export const TEXT = `${NAME}!`;'],
        ['a variable', 'export let count = 0;'],
        ['a function', 'export function twice(value: number): number { return value * 2; }'],
        ['an import with code', "import { twice } from './twice.js';\nexport type Twice = typeof twice;"],
        ['an import for its side effects', "import './polyfill.js';"],
        ['a re-export of values', "export { twice } from './twice.js';"],
    ])('is false for %s', (_case, source) => {
        expect(isDeclarationOnlyModule(source)).toBe(false);
    });
});
