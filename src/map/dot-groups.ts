/**
 * Grouping of map dots that would overlap at the current zoom (the results
 * map, ADR-043): each group is drawn as one dot with a count. Pure.
 *
 * @module map/dot-groups
 */

/** A position on the map in screen pixels at one zoom */
export interface PixelPoint {
    readonly x: number;
    readonly y: number;
}

/** Dots drawn as one */
export interface DotGroup<T> {
    /** The members in their given order; the first one places the group */
    readonly items: readonly T[];
    /** Where the group is drawn: its first member's position */
    readonly at: PixelPoint;
}

/**
 * Group the items whose dots lie within `distance` pixels of a group's first
 * member. Items are taken in their order, so the first (best ranked) item of
 * a group places it, and a group's members never lie further than `distance`
 * from that point. Uses a spatial hash grid (cell size = `distance`) so large
 * layers (thousands of collectables and pictures) group in O(N) instead of O(N²).
 * @param items - Items in their ranking order
 * @param position - An item's position in pixels
 * @param distance - Largest distance in pixels at which dots count as overlapping
 * @returns Groups in the order of their first members; single items form groups of one
 *
 * @example
 * groupNearby([a, b, c], item => item.pixel, 16) // [{ items: [a, c], at: a.pixel }, { items: [b], at: b.pixel }]
 */
export function groupNearby<T>(items: readonly T[], position: (item: T) => PixelPoint, distance: number): DotGroup<T>[] {
    if (items.length === 0) { return []; }
    if (distance <= 0) { return groupSameSpot(items, position); }
    const groups: { readonly items: T[]; readonly at: PixelPoint; readonly order: number }[] = [];
    const grid = new Map<string, { readonly items: T[]; readonly at: PixelPoint; readonly order: number }[]>();
    const limit = distance * distance;
    for (const item of items) {
        const point = position(item);
        const cellX = Math.floor(point.x / distance);
        const cellY = Math.floor(point.y / distance);
        const nearest = findNearestGroup(grid, cellX, cellY, point, limit);
        if (nearest) {
            nearest.items.push(item);
        } else {
            const group = { items: [item], at: point, order: groups.length };
            groups.push(group);
            const key = `${String(cellX)},${String(cellY)}`;
            const bucket = grid.get(key);
            if (bucket) { bucket.push(group); } else { grid.set(key, [group]); }
        }
    }
    return groups;
}

/**
 * Group items that share the exact same pixel coordinates (`distance <= 0`)
 * @param items - Items in their ranking order
 * @param position - An item's position in pixels
 * @returns Groups in the order of their first members
 */
function groupSameSpot<T>(items: readonly T[], position: (item: T) => PixelPoint): DotGroup<T>[] {
    const groups: { readonly items: T[]; readonly at: PixelPoint }[] = [];
    const bySpot = new Map<string, { readonly items: T[]; readonly at: PixelPoint }>();
    for (const item of items) {
        const point = position(item);
        const key = `${String(point.x)},${String(point.y)}`;
        const group = bySpot.get(key);
        if (group) {
            group.items.push(item);
        } else {
            const created = { items: [item], at: point };
            bySpot.set(key, created);
            groups.push(created);
        }
    }
    return groups;
}

/** Relative offsets of a cell and its 8 surrounding cells */
const NEIGHBORS: readonly (readonly [number, number])[] = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]];

/**
 * Find the nearest group within `limit` squared pixels across the 3x3 cells
 * around `(cellX, cellY)`; ties keep the earlier group
 * @param grid - Spatial hash of groups by cell key
 * @param cellX - Item's cell X
 * @param cellY - Item's cell Y
 * @param point - Item's pixel position
 * @param limit - Squared distance threshold
 * @returns Nearest overlapping group, or undefined
 */
function findNearestGroup<T>(
    grid: ReadonlyMap<string, readonly { readonly items: T[]; readonly at: PixelPoint; readonly order: number }[]>,
    cellX: number,
    cellY: number,
    point: PixelPoint,
    limit: number,
): { readonly items: T[] } | undefined {
    let nearest: { readonly items: T[]; readonly order: number } | undefined;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const [dx, dy] of NEIGHBORS) {
        for (const group of grid.get(`${String(cellX + dx)},${String(cellY + dy)}`) ?? []) {
            const squared = (group.at.x - point.x) ** 2 + (group.at.y - point.y) ** 2;
            if (squared <= limit && (squared < nearestDistance || (squared === nearestDistance && nearest !== undefined && group.order < nearest.order))) {
                nearest = group;
                nearestDistance = squared;
            }
        }
    }
    return nearest;
}
