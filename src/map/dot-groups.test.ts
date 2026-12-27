/**
 * Unit tests for grouping overlapping map dots (src/map/dot-groups.ts)
 */
import { describe, expect, test } from 'vitest';

import { groupNearby, type PixelPoint } from './dot-groups.js';

interface Dot extends PixelPoint {
    readonly name: string;
}

const dot = (name: string, x: number, y: number): Dot => ({ name, x, y });
const names = (dots: readonly Dot[], distance: number): string[][] =>
    groupNearby(dots, item => item, distance).map(group => group.items.map(item => item.name));

describe('groupNearby', () => {
    test('dots within the distance of a group\'s first dot join it, the others stay alone', () => {
        const dots = [dot('a', 0, 0), dot('far', 100, 0), dot('b', 10, 10), dot('c', 0, 16)];
        expect(names(dots, 16)).toEqual([['a', 'b', 'c'], ['far']]);
    });

    test('counts the distance from the group\'s first dot, not from a chain of neighbours', () => {
        expect(names([dot('a', 0, 0), dot('b', 12, 0), dot('c', 24, 0)], 16)).toEqual([['a', 'b'], ['c']]);
    });

    test('a dot joins the nearest group it overlaps', () => {
        const dots = [dot('left', 0, 0), dot('right', 20, 0), dot('middle', 12, 0)];
        expect(names(dots, 16)).toEqual([['left'], ['right', 'middle']]);
    });

    test('the group sits on its first dot, and a distance of 0 only merges the same spot', () => {
        const groups = groupNearby([dot('a', 5, 5), dot('b', 5, 5), dot('c', 5, 6)], item => item, 0);
        expect(groups.map(group => [group.items.length, group.at])).toEqual([[2, { name: 'a', x: 5, y: 5 }], [1, { name: 'c', x: 5, y: 6 }]]);
    });

    test('no dots, no groups', () => {
        expect(groupNearby([], item => item, 16)).toEqual([]);
    });

    test('handles negative coordinates and breaks distance ties in input order', () => {
        const dots = [dot('first', -20, -20), dot('second', 0, -20), dot('mid', -10, -20)];
        expect(names(dots, 16)).toEqual([['first', 'mid'], ['second']]);
    });

    test('groups thousands of spread-out dots consistently with pairwise distances', () => {
        const dots = Array.from({ length: 1500 }, (_, index) => dot(`d${String(index)}`, (index % 50) * 10, Math.floor(index / 50) * 10));
        const groups = groupNearby(dots, item => item, 16);
        expect(groups.reduce((sum, group) => sum + group.items.length, 0)).toBe(dots.length);
        // Every member lies within the distance of its group's first dot
        for (const group of groups) {
            for (const member of group.items) {
                expect(Math.hypot(member.x - group.at.x, member.y - group.at.y)).toBeLessThanOrEqual(16);
            }
        }
    });
});
