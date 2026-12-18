import { describe, expect,test } from 'vitest';

import type { LabelRect } from './player-labels.js';
import {
    estimateLabelWidth,
    getEdgeLabelRotation,
    getLabelRect,
    pickNamedRimMarkers,
    positionToCssClass,
    rectsOverlap,
    resolvePlayerLabelPositions,
    rimPoint,
    splitAtRim,
    spreadAngles,
    spreadRimAngles
} from './player-labels.js';

// ============================================================================
// Edge marker labels
// ============================================================================

describe('getEdgeLabelRotation', () => {
    const wide = { x: 200, y: 100 };

    test('names run into the map: horizontal from the sides, vertical from the top and bottom', () => {
        // Left edge: text runs right, from the marker inward
        expect(getEdgeLabelRotation(Math.PI, wide)).toEqual({ degrees: 0, flipped: false });
        // Right edge: ends at the marker, so it doesn't start outside the map
        expect(getEdgeLabelRotation(0, wide)).toEqual({ degrees: 0, flipped: true });
        // Top edge: text runs down from the marker
        expect(getEdgeLabelRotation(Math.PI / 2, wide)).toEqual({ degrees: 90, flipped: false });
        // Bottom edge: reads down toward the marker
        expect(getEdgeLabelRotation(-Math.PI / 2, wide)).toEqual({ degrees: 90, flipped: true });
    });

    test('never at a slant: a diagonal direction takes the edge it meets', () => {
        // 45° on a wide map meets the top edge; on a tall one the right side
        expect(getEdgeLabelRotation(Math.PI / 4, wide)).toEqual({ degrees: 90, flipped: false });
        expect(getEdgeLabelRotation(Math.PI / 4, { x: 100, y: 200 })).toEqual({ degrees: 0, flipped: true });
        expect(getEdgeLabelRotation(-3 * Math.PI / 4, { x: 100, y: 200 })).toEqual({ degrees: 0, flipped: false });
    });
});

describe('pickNamedRimMarkers', () => {
    test('a small map names only the nearest players', () => {
        // Radius 100 px leaves room for two names
        expect(pickNamedRimMarkers([300, 100, 200, 400], 100)).toEqual([false, true, true, false]);
    });

    test('a large map names everyone', () => {
        const distances = Array.from({ length: 50 }, (_unused, index) => index);
        expect(pickNamedRimMarkers(distances, 550).every(Boolean)).toBe(true);
    });
});

describe('spreadAngles', () => {
    test('leaves markers that are far enough apart alone', () => {
        expect(spreadAngles([0, 1, 2], 0.1)).toEqual([0, 1, 2]);
    });

    test('spreads a crowd evenly around where it was', () => {
        const spread = spreadAngles([1, 1, 1], 0.1);
        expect(spread.toSorted((a, b) => a - b).map(angle => Number(angle.toFixed(6)))).toEqual([0.9, 1, 1.1]);
    });

    test('keeps every pair apart, also across the ±π seam', () => {
        const input = [Math.PI - 0.01, -Math.PI + 0.01, Math.PI, 0];
        const spread = spreadAngles(input, 0.05).map(angle => ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
        const sorted = spread.toSorted((a, b) => a - b);
        for (const [index, angle] of sorted.entries()) {
            const next = sorted[(index + 1) % sorted.length] ?? angle;
            expect((next - angle + 2 * Math.PI) % (2 * Math.PI)).toBeGreaterThanOrEqual(0.05 - 1e-9);
        }
    });
});

describe('spreadRimAngles', () => {
    test('spreads names by the name gap and dots by the dot gap, each among themselves', () => {
        const spread = spreadRimAngles([1, 1, 1, 1], [true, false, true, false], { named: 0.2, dot: 0.05 });
        const rounded = spread.map(angle => Number(angle.toFixed(6)));
        expect([rounded[0] ?? 0, rounded[2] ?? 0].toSorted((a, b) => a - b)).toEqual([0.9, 1.1]);
        expect([rounded[1] ?? 0, rounded[3] ?? 0].toSorted((a, b) => a - b)).toEqual([0.975, 1.025]);
    });

    test('leaves markers that are far enough apart alone', () => {
        expect(spreadRimAngles([0, 2], [true, false], { named: 0.2, dot: 0.05 })).toEqual([0, 2]);
    });
});

describe('splitAtRim', () => {
    const center = { lat: 10, lng: 10 };

    test('keeps what is within the map on it, and gives the rest its direction', () => {
        const points = [{ lat: 10, lng: 12 }, { lat: 10, lng: 15 }, { lat: 16, lng: 10 }, { lat: 10, lng: 4 }];
        const { onMap, onRim } = splitAtRim(points, point => point, center, { x: 2, y: 2 });

        expect(onMap.map(({ item }) => item)).toEqual([{ lat: 10, lng: 12 }]);
        expect(onRim.map(({ coords, angle }) => [coords.lng, Number(angle.toFixed(6))]))
            .toEqual([[15, 0], [10, Number((Math.PI / 2).toFixed(6))], [4, Number(Math.PI.toFixed(6))]]);
    });

    test('keeps the map\'s corners on it, and a wide map\'s sides', () => {
        const corner = { lat: 12, lng: 12 };
        const side = { lat: 10, lng: 17 };
        const { onMap } = splitAtRim([corner, side], point => point, center, { x: 8, y: 2 });
        expect(onMap.map(({ item }) => item)).toEqual([corner, side]);
    });

    test('reads each position through the lookup', () => {
        const players = [{ name: 'Ann', at: { lat: 30, lng: 10 } }];
        expect(splitAtRim(players, player => player.at, center, { x: 5, y: 5 }).onRim[0]?.item.name).toBe('Ann');
    });
});

// + 0 turns −0 into 0
const round = (point: { x: number; y: number }): [number, number] => [Math.round(point.x) + 0, Math.round(point.y) + 0];

describe('rimPoint', () => {
    test('meets the side in the middle of each edge', () => {
        expect(round(rimPoint(0, { x: 200, y: 100 }))).toEqual([200, 0]);
        expect(round(rimPoint(Math.PI / 2, { x: 200, y: 100 }))).toEqual([0, -100]);
    });

    test('meets the nearer edge on a diagonal: a wide map\'s top', () => {
        expect(round(rimPoint(Math.PI / 4, { x: 200, y: 100 }))).toEqual([100, -100]);
        expect(round(rimPoint(-3 * Math.PI / 4, { x: 200, y: 100 }))).toEqual([-100, 100]);
    });
});

// ============================================================================
// estimateLabelWidth
// ============================================================================

describe('estimateLabelWidth', () => {
    test('short name returns char-based width', () => {
        // 3 chars × 6px + 8px padding = 26
        expect(estimateLabelWidth('Bob')).toBe(26);
    });

    test('caps at 80px for long names', () => {
        expect(estimateLabelWidth('ThisIsAVeryLongPlayerName')).toBe(80);
    });

    test('empty name returns padding only', () => {
        expect(estimateLabelWidth('')).toBe(8);
    });

    test('boundary name just under cap', () => {
        // 12 chars × 6 + 8 = 80, exactly at cap
        expect(estimateLabelWidth('TwelveChars!')).toBe(80);
    });
});

// ============================================================================
// getLabelRect
// ============================================================================

describe('getLabelRect', () => {
    const labelWidth = 40;
    const markerX = 100;
    const markerY = 100;

    test('right position places label to the right of marker', () => {
        const rect = getLabelRect(markerX, markerY, labelWidth, 'right');
        expect(rect.x).toBe(116); // 100 + 16 offset
        expect(rect.width).toBe(40);
        expect(rect.height).toBe(14);
    });

    test('left position places label to the left of marker', () => {
        const rect = getLabelRect(markerX, markerY, labelWidth, 'left');
        expect(rect.x).toBe(44); // 100 - 16 - 40
        expect(rect.width).toBe(40);
    });

    test('top position centres label above marker', () => {
        const rect = getLabelRect(markerX, markerY, labelWidth, 'top');
        expect(rect.x).toBe(80); // 100 - 40/2
        expect(rect.y).toBe(76); // 100 - 6 (radius) - 4 - 14 (height)
    });

    test('bottom position centres label below marker', () => {
        const rect = getLabelRect(markerX, markerY, labelWidth, 'bottom');
        expect(rect.x).toBe(80); // 100 - 40/2
        expect(rect.y).toBe(110); // 100 + 6 (radius) + 4
    });

    test('label height is always 14px', () => {
        for (const pos of ['right', 'left', 'top', 'bottom'] as const) {
            expect(getLabelRect(50, 50, 30, pos).height).toBe(14);
        }
    });
});

// ============================================================================
// rectsOverlap
// ============================================================================

describe('rectsOverlap', () => {
    test('identical rects overlap', () => {
        const rect: LabelRect = { x: 0, y: 0, width: 10, height: 10 };
        expect(rectsOverlap(rect, rect)).toBe(true);
    });

    test('non-overlapping rects return false', () => {
        const a: LabelRect = { x: 0, y: 0, width: 10, height: 10 };
        const b: LabelRect = { x: 20, y: 20, width: 10, height: 10 };
        expect(rectsOverlap(a, b)).toBe(false);
    });

    test('touching edges do not overlap (exclusive boundaries)', () => {
        const a: LabelRect = { x: 0, y: 0, width: 10, height: 10 };
        const b: LabelRect = { x: 10, y: 0, width: 10, height: 10 };
        expect(rectsOverlap(a, b)).toBe(false);
    });

    test('partial overlap returns true', () => {
        const a: LabelRect = { x: 0, y: 0, width: 10, height: 10 };
        const b: LabelRect = { x: 5, y: 5, width: 10, height: 10 };
        expect(rectsOverlap(a, b)).toBe(true);
    });

    test('one rect inside another', () => {
        const outer: LabelRect = { x: 0, y: 0, width: 100, height: 100 };
        const inner: LabelRect = { x: 25, y: 25, width: 10, height: 10 };
        expect(rectsOverlap(outer, inner)).toBe(true);
    });
});

// ============================================================================
// positionToCssClass
// ============================================================================

describe('positionToCssClass', () => {
    test('right returns empty string (default CSS)', () => {
        expect(positionToCssClass('right')).toBe('');
    });

    test('left returns label-left', () => {
        expect(positionToCssClass('left')).toBe('label-left');
    });

    test('top returns label-top', () => {
        expect(positionToCssClass('top')).toBe('label-top');
    });

    test('bottom returns label-bottom', () => {
        expect(positionToCssClass('bottom')).toBe('label-bottom');
    });
});

// ============================================================================
// resolvePlayerLabelPositions
// ============================================================================

describe('resolvePlayerLabelPositions', () => {
    test('single marker defaults to right', () => {
        const result = resolvePlayerLabelPositions([
            { name: 'Alice', screenX: 100, screenY: 100 }
        ]);
        expect(result).toHaveLength(1);
        expect(result[0]?.cssClass).toBe('');
        expect(result[0]?.name).toBe('Alice');
    });

    test('two distant markers both get right', () => {
        const result = resolvePlayerLabelPositions([
            { name: 'Alice', screenX: 100, screenY: 100 },
            { name: 'Bob', screenX: 100, screenY: 300 }
        ]);
        expect(result[0]?.cssClass).toBe('');
        expect(result[1]?.cssClass).toBe('');
    });

    test('two stacked markers: second gets left', () => {
        // Same position → right labels overlap, second should get 'left'
        const result = resolvePlayerLabelPositions([
            { name: 'Alice', screenX: 100, screenY: 100 },
            { name: 'Bob', screenX: 100, screenY: 100 }
        ]);
        expect(result[0]?.cssClass).toBe('');          // right (default)
        expect(result[1]?.cssClass).toBe('label-left'); // avoids right
    });

    test('first marker in array has priority', () => {
        // The navigating player should be passed first by the caller
        const result = resolvePlayerLabelPositions([
            { name: 'Navigator', screenX: 100, screenY: 100 },
            { name: 'Other', screenX: 100, screenY: 100 }
        ]);
        expect(result[0]?.cssClass).toBe('');
        expect(result[1]?.cssClass).toBe('label-left');
    });

    test('three stacked markers use different positions', () => {
        const result = resolvePlayerLabelPositions([
            { name: 'A', screenX: 100, screenY: 100 },
            { name: 'B', screenX: 100, screenY: 100 },
            { name: 'C', screenX: 100, screenY: 100 }
        ]);
        const classes = result.map(l => l.cssClass);
        // right, left, then top or bottom
        expect(classes[0]).toBe('');
        expect(classes[1]).toBe('label-left');
        expect(classes[2]).toBe('label-top');
    });

    test('four stacked markers exhaust positions, fifth falls back to right', () => {
        const markers = ['A', 'B', 'C', 'D', 'E'].map(name => ({
            name, screenX: 100, screenY: 100
        }));
        const result = resolvePlayerLabelPositions(markers);
        // Four unique positions used, fifth falls back to right
        expect(result).toHaveLength(5);
        expect(result[4]?.cssClass).toBe(''); // fallback to right
    });

    test('empty input returns empty output', () => {
        const result = resolvePlayerLabelPositions([]);
        expect(result).toHaveLength(0);
    });

    test('each result includes the player name', () => {
        const result = resolvePlayerLabelPositions([
            { name: 'Alice', screenX: 50, screenY: 50 },
            { name: 'Bob', screenX: 200, screenY: 200 }
        ]);
        expect(result[0]?.name).toBe('Alice');
        expect(result[1]?.name).toBe('Bob');
    });

    test('each result includes a bounding rect', () => {
        const result = resolvePlayerLabelPositions([
            { name: 'Alice', screenX: 100, screenY: 100 }
        ]);
        const rect = result[0]?.rect;
        expect(rect).toBeDefined();
        expect(rect!.width).toBeGreaterThan(0);
        expect(rect!.height).toBeGreaterThan(0);
    });
});
