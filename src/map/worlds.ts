/**
 * World names: whether a world is the Nether, its tile path name and its
 * display name. A module of its own because the page needs it without a map
 * (trade rows, cart route, Nearby), while the rest of the map maths
 * (`map-math.ts`) only loads with a map (ADR-021).
 *
 * @module map/worlds
 */

/**
 * Check if a world name represents the Nether dimension.
 *
 * @param world - World name (e.g., 'world_nether', 'minecraft:the_nether')
 * @returns true if world is the Nether
 *
 * @example
 * isNether('world_nether')        // true
 * isNether('minecraft:the_nether') // true
 * isNether('world')               // false
 */
export function isNether(world: string): boolean {
    return world.toLowerCase().includes('nether');
}

/**
 * Get world ID for tile URLs from world name.
 * Normalizes various Minecraft world name formats to tile path names.
 *
 * @param world - World name in any format
 * @returns Normalized world ID ('overworld', 'the_nether', or 'the_end')
 *
 * @example
 * getWorldId('world')              // 'overworld'
 * getWorldId('minecraft:the_nether') // 'the_nether'
 * getWorldId('world_the_end')      // 'the_end'
 */
export function getWorldId(world: string): 'overworld' | 'the_nether' | 'the_end' {
    const lower = world.toLowerCase();
    if (lower.includes('nether')) {
        return 'the_nether';
    }
    if (lower.includes('end')) {
        return 'the_end';
    }
    return 'overworld';
}

/**
 * Get a human-readable display name for a world.
 *
 * @param world - The raw world identifier
 * @returns Display name for the world
 *
 * @example
 * getWorldDisplayName('the_nether') // 'Nether'
 */
export function getWorldDisplayName(world: string): string {
    if (world.includes('nether')) {
        return 'Nether';
    }
    if (world.includes('end')) {
        return 'The End';
    }
    return 'Overworld';
}
