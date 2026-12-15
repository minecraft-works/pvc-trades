import { describe, expect, test } from 'vitest';

import { measureSource } from './size-measure.js';

const sizes = (text: string): Record<string, number> =>
    Object.fromEntries(measureSource('x.ts', text).functions.map((function_) => [function_.name, function_.lines]));

describe('measureSource', () => {
    test('counts lines of code, not blank or comment-only lines', () => {
        const text = [
            '/** A JSDoc block */',
            'const a = 1; // a trailing comment counts as code',
            '',
            ' '.repeat(3),
            '// a line comment',
            '/*',
            '  a block comment',
            '*/',
            'const b = `x',
            '',
            'y`;'
        ].join('\n');
        expect(measureSource('x.ts', text).lines).toBe(3);
    });

    test('counts a function from its first to its last line, nested functions included', () => {
        const text = [
            'export function outer(): void {',
            '    // a comment',
            '    const inner = (): number => {',
            '        return 1;',
            '    };',
            '',
            '    inner();',
            '}'
        ].join('\n');
        expect(measureSource('x.ts', text).functions).toEqual([
            { name: 'outer', line: 1, lines: 6 },
            { name: 'outer > inner', line: 3, lines: 3 }
        ]);
    });

    test('names methods, assigned functions and callbacks', () => {
        const text = [
            'class Cart {',
            '    constructor() { this.a = 1; }',
            '    get size(): number { return 1; }',
            '    add(): void {}',
            '}',
            'const handlers = { onClick: () => {}, onKey() {} };',
            "describe('cart', () => { test('adds', () => {}); });",
            'items.map(function () { return 1; });',
            'module.exports = function () {};'
        ].join('\n');
        expect(Object.keys(sizes(text))).toEqual([
            'Cart.constructor',
            'Cart.size',
            'Cart.add',
            'onClick',
            'onKey',
            "describe('cart')",
            "describe('cart') > test('adds')",
            'items.map()',
            'module.exports'
        ]);
    });

    test('numbers repeated names and leaves out immediately invoked functions and overloads', () => {
        const text = [
            'export function parse(a: string): string;',
            'export function parse(a: string): string { return a; }',
            'list.forEach(() => {});',
            'list.forEach(() => {});',
            '(() => { run(); })();',
            '(function () { run(); })();'
        ].join('\n');
        expect(Object.keys(sizes(text))).toEqual(['parse', 'list.forEach()', 'list.forEach() #2']);
    });
});
