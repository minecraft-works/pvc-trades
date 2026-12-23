import { describe, expect, test } from 'vitest';

import { canonicalJson, mapDraw } from './map-draw.js';

const elytra = { query: 'elytra', shops: 'a|b', around: '' };

describe('canonicalJson', () => {
    test('is the same whatever order the keys were set in', () => {
        expect(canonicalJson({ b: [1, { d: 1, c: 2 }], a: 'x' })).toBe(canonicalJson({ a: 'x', b: [1, { c: 2, d: 1 }] }));
    });

    test('leaves undefined out and tells other values apart', () => {
        expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
        expect(canonicalJson({ b: 1 })).not.toBe(canonicalJson({ b: 2 }));
    });
});

describe('mapDraw', () => {
    test('fits the first map to the results', () => {
        expect(mapDraw(undefined, elytra)).toBe('fit');
    });

    test('leaves the map alone for the same search and shops', () => {
        expect(mapDraw(elytra, { ...elytra })).toBe('none');
    });

    test('fits the map when the player asks for other shops', () => {
        expect(mapDraw(elytra, { ...elytra, query: 'diamond', shops: 'c' })).toBe('fit');
    });

    test('draws the Nearby circle again where the map looks when "me" walks, with the same shops or other ones', () => {
        const walked = { ...elytra, around: '{"x":900,"z":400}' };
        expect(mapDraw(elytra, walked)).toBe('keep');
        expect(mapDraw(elytra, { ...walked, shops: 'a' })).toBe('keep');
    });

    test('keeps where the map looks when a refresh changes the shops', () => {
        expect(mapDraw(elytra, { ...elytra, shops: 'a' })).toBe('keep');
    });

    test('keeps where the map looks when the search finds the same shops', () => {
        expect(mapDraw(elytra, { ...elytra, query: 'elytra ' })).toBe('keep');
    });
});
