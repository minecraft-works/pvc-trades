import { describe, expect, test } from 'vitest';

import { declutter, type DeclutterDot, segmentsCross } from './declutter.js';
import type { PixelPoint } from './dot-groups.js';

const SPACING = 20;

/**
 * The smallest distance between two of the places
 * @param places - The places
 * @returns It, in pixels
 */
function closest(places: readonly PixelPoint[]): number {
    return Math.min(...places.flatMap((a, index) => places.slice(index + 1).map(b => Math.hypot(a.x - b.x, a.y - b.y))));
}

/**
 * How many pairs of lines from spots to places cross
 * @param dots - The dots, with their spots
 * @param places - Their places
 * @returns The count
 */
function crossings(dots: readonly DeclutterDot[], places: readonly PixelPoint[]): number {
    let count = 0;
    for (let a = 0; a < dots.length; a++) {
        for (let b = a + 1; b < dots.length; b++) {
            const [dotA, dotB, placeA, placeB] = [dots[a], dots[b], places[a], places[b]];
            if (dotA && dotB && placeA && placeB && segmentsCross(dotA.anchor, placeA, dotB.anchor, placeB)) { count++; }
        }
    }
    return count;
}

/**
 * A dense town of shops: some on one spot, the rest a few pixels apart
 * @returns Its dots
 */
function town(): DeclutterDot[] {
    const dots: DeclutterDot[] = Array.from({ length: 6 }, () => ({ anchor: { x: 100, y: 100 } }));
    for (let index = 0; index < 40; index++) { dots.push({ anchor: { x: 60 + ((index * 37) % 90), y: 70 + ((index * 53) % 70) } }); }
    return dots;
}

describe('declutter', () => {
    test('dots that don\'t overlap stay on their spots', () => {
        const dots = [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 50, y: 0 } }];
        expect(declutter(dots, SPACING)).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }]);
    });

    test('dots on one spot are set apart around it, as near as they fit', () => {
        const places = declutter(Array.from({ length: 4 }, () => ({ anchor: { x: 0, y: 0 } })), SPACING);
        expect(closest(places)).toBeGreaterThan(SPACING - 0.5);
        for (const place of places) { expect(Math.hypot(place.x, place.y)).toBeLessThan(SPACING * 1.5); }
    });

    test('in a dense town no dot covers another and no two lines cross', () => {
        const dots = town();
        const places = declutter(dots, SPACING);
        expect(closest(places)).toBeGreaterThan(SPACING - 0.5);
        expect(crossings(dots, places)).toBe(0);
    });

    test('the selected shop stays on its spot; the others make room', () => {
        const dots = [{ anchor: { x: 0, y: 0 }, fixed: true }, { anchor: { x: 5, y: 0 } }, { anchor: { x: 0, y: 5 } }];
        const places = declutter(dots, SPACING);
        expect(places[0]).toEqual({ x: 0, y: 0 });
        expect(closest(places)).toBeGreaterThan(SPACING - 0.5);
    });

    test('gives the same places every time', () => {
        expect(declutter(town(), SPACING)).toEqual(declutter(town(), SPACING));
    });
});

describe('segmentsCross', () => {
    test('crossing segments cross; parallel ones and those meeting at an end don\'t', () => {
        expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
        expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 })).toBe(false);
        expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 })).toBe(false);
    });
});
