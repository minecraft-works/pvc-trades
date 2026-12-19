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
 * from that point.
 * @param items - Items in their ranking order
 * @param position - An item's position in pixels
 * @param distance - Largest distance in pixels at which dots count as overlapping
 * @returns Groups in the order of their first members; single items form groups of one
 *
 * @example
 * groupNearby([a, b, c], item => item.pixel, 16) // [{ items: [a, c], at: a.pixel }, { items: [b], at: b.pixel }]
 */
export function groupNearby<T>(items: readonly T[], position: (item: T) => PixelPoint, distance: number): DotGroup<T>[] {
    const groups: { readonly items: T[]; readonly at: PixelPoint }[] = [];
    const limit = distance * distance;
    for (const item of items) {
        const point = position(item);
        let nearest: { readonly items: T[] } | undefined;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (const group of groups) {
            const squared = (group.at.x - point.x) ** 2 + (group.at.y - point.y) ** 2;
            if (squared <= limit && squared < nearestDistance) {
                nearest = group;
                nearestDistance = squared;
            }
        }
        if (nearest) { nearest.items.push(item); } else { groups.push({ items: [item], at: point }); }
    }
    return groups;
}
