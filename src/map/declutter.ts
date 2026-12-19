/**
 * Shop dots set apart when they would overlap (the results map from close
 * enough, ADR-058): each dot as near its shop's spot as it can be without
 * covering another, with a line back to the spot when moved, the lines never
 * crossing. A cheap, deterministic recipe:
 *
 * 1. Dots on the same spot start on a small sunflower spiral around it.
 * 2. Collision relaxation, as d3-force's collide: overlapping dots push each
 *    other apart (a fixed dot, the selected shop, doesn't move), while a weak
 *    spring pulls each back to its spot; then rounds of collisions alone.
 * 3. Crossing removal: when two dots' lines cross, the dots swap places.
 *    That shortens the lines' total length, so it ends, and it keeps the set
 *    of places, so no overlap comes back.
 *
 * Pure.
 *
 * @module map/declutter
 */

import type { PixelPoint } from './dot-groups.js';

/** A dot to place: its shop's spot, and whether it stays there */
export interface DeclutterDot {
    readonly anchor: PixelPoint;
    /** Stays on its spot (the selected shop, under its pin); the others make room */
    readonly fixed?: boolean;
}

/** Rounds of relaxation with the spring, then of collisions alone */
const RELAX_ROUNDS = 60;
const SETTLE_ROUNDS = 80;
/** How strongly a dot is pulled back to its spot each round, at first */
const SPRING = 0.08;
/** Overlaps smaller than this (pixels) count as none */
const TOLERANCE = 0.25;
/** The golden angle, for the spiral of dots on one spot */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Most passes of crossing removal */
const MAX_UNCROSS_PASSES = 40;

/** A dot while it is placed */
interface Placed {
    x: number;
    y: number;
    readonly anchor: PixelPoint;
    readonly fixed: boolean;
}

/**
 * The starting places: each dot on its spot, those sharing a spot on a sunflower spiral around it
 * @param dots - The dots
 * @param spacing - Distance between dots' centres
 * @returns The dots, placed
 */
function start(dots: readonly DeclutterDot[], spacing: number): Placed[] {
    const seen = new Map<string, number>();
    return dots.map(({ anchor, fixed = false }) => {
        const key = `${String(Math.round(anchor.x))},${String(Math.round(anchor.y))}`;
        const index = seen.get(key) ?? 0;
        seen.set(key, index + 1);
        const radius = fixed || index === 0 ? 0 : (spacing / 2) * Math.sqrt(index);
        return { x: anchor.x + radius * Math.cos(index * GOLDEN_ANGLE), y: anchor.y + radius * Math.sin(index * GOLDEN_ANGLE), anchor, fixed };
    });
}

/**
 * Push two dots apart when they overlap: each half the way, a fixed one not at all
 * @param a - A dot
 * @param b - Another, not further left
 * @param spacing - Distance between dots' centres
 * @returns How much they overlapped, in pixels
 */
function pushApart(a: Placed, b: Placed, spacing: number): number {
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance >= spacing || (a.fixed && b.fixed)) { return 0; }
    // On one place: apart along the line between their spots, else straight down
    const fromSpots = { x: b.anchor.x - a.anchor.x, y: b.anchor.y - a.anchor.y || 1 };
    const direction = distance === 0 ? fromSpots : { x: b.x - a.x, y: b.y - a.y };
    const length = Math.hypot(direction.x, direction.y);
    const overlap = spacing - distance;
    let shareA = 0.5;
    if (a.fixed) { shareA = 0; } else if (b.fixed) { shareA = 1; }
    a.x -= (direction.x / length) * overlap * shareA;
    a.y -= (direction.y / length) * overlap * shareA;
    b.x += (direction.x / length) * overlap * (1 - shareA);
    b.y += (direction.y / length) * overlap * (1 - shareA);
    return overlap;
}

/**
 * One round of collisions: overlapping dots are pushed apart along the line between them
 * @param placed - The dots
 * @param spacing - Distance between dots' centres
 * @returns The largest overlap found, in pixels
 */
function collide(placed: readonly Placed[], spacing: number): number {
    // Sweep along x: only dots less than a spacing apart in x can overlap
    const order = placed.toSorted((a, b) => a.x - b.x);
    let worst = 0;
    for (const [index, a] of order.entries()) {
        for (const b of order.slice(index + 1)) {
            if (b.x - a.x >= spacing) { break; }
            worst = Math.max(worst, pushApart(a, b, spacing));
        }
    }
    return worst;
}

/**
 * Whether two segments cross (touching ends don't count)
 * @param p1 - First segment's start
 * @param p2 - First segment's end
 * @param q1 - Second segment's start
 * @param q2 - Second segment's end
 * @returns True when they cross
 */
export function segmentsCross(p1: PixelPoint, p2: PixelPoint, q1: PixelPoint, q2: PixelPoint): boolean {
    const side = (a: PixelPoint, b: PixelPoint, c: PixelPoint): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const d1 = side(q1, q2, p1);
    const d2 = side(q1, q2, p2);
    const d3 = side(p1, p2, q1);
    const d4 = side(p1, p2, q2);
    return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Swap two dots' places when their lines to their spots cross
 * @param a - A dot
 * @param b - Another
 * @returns Whether they swapped
 */
function swapIfCrossing(a: Placed, b: Placed): boolean {
    if (!segmentsCross(a.anchor, a, b.anchor, b)) { return false; }
    const { x, y } = a;
    a.x = b.x;
    a.y = b.y;
    b.x = x;
    b.y = y;
    return true;
}

/**
 * Swap the places of dots whose lines cross, until none do (or enough passes)
 * @param placed - The dots
 */
function uncross(placed: readonly Placed[]): void {
    const movable = placed.filter(dot => !dot.fixed);
    for (let pass = 0; pass < MAX_UNCROSS_PASSES; pass++) {
        const swaps = movable.flatMap((a, index) => movable.slice(index + 1).map(b => swapIfCrossing(a, b))).filter(Boolean).length;
        if (swaps === 0) { return; }
    }
}

/**
 * Place dots so none covers another, each as near its spot as it can be, their lines to their spots not crossing
 * @param dots - The dots: their shops' spots in pixels, and whether they stay there
 * @param spacing - The least distance between two dots' centres, in pixels
 * @returns Each dot's place, in the dots' order
 *
 * @example
 * declutter([{ anchor: { x: 0, y: 0 } }, { anchor: { x: 0, y: 0 } }], 20) // two places 20 px apart around (0, 0)
 */
export function declutter(dots: readonly DeclutterDot[], spacing: number): PixelPoint[] {
    const placed = start(dots, spacing);
    for (let round = 0; round < RELAX_ROUNDS; round++) {
        collide(placed, spacing);
        const pull = SPRING * (1 - round / RELAX_ROUNDS);
        for (const dot of placed) {
            if (dot.fixed) { continue; }
            dot.x += (dot.anchor.x - dot.x) * pull;
            dot.y += (dot.anchor.y - dot.y) * pull;
        }
    }
    for (let round = 0; round < SETTLE_ROUNDS && collide(placed, spacing) > TOLERANCE; round++) { /* settle */ }
    uncross(placed);
    return placed.map(({ x, y }) => ({ x, y }));
}
