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

/**
 * Places for a group's dots spread around its spot, so each can be seen and
 * picked (each keeps a line to where its shop is): on rings around it, the
 * first `minRadius` out and each next one `spacing` further, as many on a
 * ring as fit `spacing` apart, from the top going clockwise
 * @param center - The group's spot in pixels
 * @param count - How many dots
 * @param spacing - Pixels between neighbouring dots, and between rings
 * @param minRadius - The first ring's radius, clear of the spot itself
 * @returns One place per dot, the inner rings first
 *
 * @example
 * spreadAround({ x: 0, y: 0 }, 2, 28, 30) // [{ x: 0, y: -30 }, { x: 0, y: 30 }]
 */
export function spreadAround(center: PixelPoint, count: number, spacing: number, minRadius: number): PixelPoint[] {
    const places: PixelPoint[] = [];
    let radius = minRadius;
    while (places.length < count) {
        const fits = Math.max(1, Math.floor((2 * Math.PI * radius) / spacing));
        const here = Math.min(fits, count - places.length);
        for (let index = 0; index < here; index++) {
            const angle = -Math.PI / 2 + (2 * Math.PI * index) / here;
            places.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
        }
        radius += spacing;
    }
    return places;
}