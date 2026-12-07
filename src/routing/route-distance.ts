/**
 * Distances between points, nether coordinates counted as overworld ones
 * (ADR-008). Apart from the route optimiser, so the initial bundle (the Dist
 * column, the Nearby filter) does not carry the optimiser. Pure.
 *
 * @module routing/route-distance
 */

/**
 * Convert coordinates to overworld-equivalent for distance calculation.
 * Nether coordinates are multiplied by 8 (1 nether block = 8 overworld blocks).
 *
 * @param x - X coordinate
 * @param z - Z coordinate
 * @param world - World name
 * @returns Overworld-equivalent coordinates
 *
 * @example
 * toOverworldEquivalent(100, 50, 'the_nether')  // { x: 800, z: 400 }
 * toOverworldEquivalent(100, 50, 'overworld')   // { x: 100, z: 50 }
 */
export function toOverworldEquivalent(x: number, z: number, world: string): { readonly x: number; readonly z: number } {
    if (world.toLowerCase().includes('nether')) {
        return { x: x * 8, z: z * 8 };
    }
    return { x, z };
}

/**
 * Calculate distance between two points in overworld-equivalent coordinates.
 * Automatically converts nether coordinates for accurate cross-world distances.
 *
 * @param x1 - First point X
 * @param z1 - First point Z
 * @param world1 - First point world
 * @param x2 - Second point X
 * @param z2 - Second point Z
 * @param world2 - Second point world
 * @returns Distance in overworld blocks
 *
 * @example
 * // Same-world distance
 * calculateRouteDistance(0, 0, 'overworld', 100, 100, 'overworld') // ~141.4
 *
 * // Cross-world: nether point at (100, 100) = overworld (800, 800)
 * calculateRouteDistance(0, 0, 'overworld', 100, 100, 'the_nether') // ~1131.4
 */
export function calculateRouteDistance(
    x1: number, z1: number, world1: string,
    x2: number, z2: number, world2: string
): number {
    const p1 = toOverworldEquivalent(x1, z1, world1);
    const p2 = toOverworldEquivalent(x2, z2, world2);
    return Math.hypot(p1.x - p2.x, p1.z - p2.z);
}
