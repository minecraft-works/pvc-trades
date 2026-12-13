import { describe, expect, test } from 'vitest';

import { shortPath } from './map-art-seriation.js';

type Point = readonly [number, number];

/**
 * Euclidean distances between points, row by row
 * @param points - The points
 * @returns The `count × count` matrix
 */
function matrixOf(points: readonly Point[]): Float32Array {
    const matrix = new Float32Array(points.length * points.length);
    for (const [row, [x1, y1]] of points.entries()) {
        for (const [column, [x2, y2]] of points.entries()) {
            matrix[row * points.length + column] = Math.hypot(x1 - x2, y1 - y2);
        }
    }
    return matrix;
}

/**
 * The length of a path through points
 * @param points - The points
 * @param path - Their visiting order
 * @returns The sum of its steps
 */
function lengthOf(points: readonly Point[], path: readonly number[]): number {
    let length = 0;
    for (let step = 1; step < path.length; step++) {
        const [x1, y1] = points[path[step - 1] ?? 0] ?? [0, 0];
        const [x2, y2] = points[path[step] ?? 0] ?? [0, 0];
        length += Math.hypot(x1 - x2, y1 - y2);
    }
    return length;
}

/**
 * Points from a fixed linear congruential generator, so the test is the same on every run
 * @param count - How many
 * @param seed - Where the generator starts
 * @returns Points in a 1000 × 1000 square
 */
function scatter(count: number, seed: number): Point[] {
    let state = seed;
    const next = (): number => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
        return Math.floor((state / 2_147_483_648) * 1000);
    };
    return Array.from({ length: count }, () => [next(), next()] as const);
}

/**
 * Whether a path visits every item once, from the first
 * @param path - The path
 * @param count - Items
 * @returns True for a permutation of 0…count-1 starting at 0
 */
function isPathFromFirst(path: readonly number[], count: number): boolean {
    return path.length === count && (count === 0 || path[0] === 0)
        && [...path].toSorted((a, b) => a - b).every((item, index) => item === index);
}

describe('shortPath', () => {
    test.each([0, 1, 2])('visits all of %i items', (count) => {
        const points = scatter(count, 3);
        expect([...shortPath(matrixOf(points), count)]).toEqual(Array.from({ length: count }, (_, index) => index));
    });

    test('walks points on a line in order from the end it starts at', () => {
        const points: Point[] = [[0, 0], [7, 0], [2, 0], [9, 0], [3, 0], [1, 0], [8, 0]];
        const path = [...shortPath(matrixOf(points), points.length)];
        expect(path.map(item => points[item]?.[0])).toEqual([0, 1, 2, 3, 7, 8, 9]);
    });

    test('keeps the given order when every item is as far from every other', () => {
        expect([...shortPath(new Float32Array(25), 5)]).toEqual([0, 1, 2, 3, 4]);
    });

    test('goes to the nearest item at each step, so like items end up side by side', () => {
        // Two clusters far apart: the path finishes one before it jumps to the other
        const points: Point[] = [[0, 0], [500, 500], [2, 1], [501, 502], [1, 3], [503, 500], [3, 2]];
        const path = [...shortPath(matrixOf(points), points.length)];
        const cluster = path.map(item => ((points[item]?.[0] ?? 0) < 100 ? 'a' : 'b'));
        expect(cluster).toEqual(['a', 'a', 'a', 'a', 'b', 'b', 'b']);
    });

    test.each([12, 40, 150])('gives a path through all of %i scattered items from the first, no longer than going there in their own order', (count) => {
        const points = scatter(count, count);
        const path = [...shortPath(matrixOf(points), count)];
        const ownOrder = Array.from({ length: count }, (_, index) => index);
        expect(isPathFromFirst(path, count)).toBe(true);
        expect(lengthOf(points, path)).toBeLessThan(lengthOf(points, ownOrder) / 2);
    });
});
