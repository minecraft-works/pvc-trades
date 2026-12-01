/**
 * Tile Coordinate Utilities
 * 
 * Block ↔ tile coordinate transforms: the single source for which tile a
 * block is in and which blocks a tile covers. Map projections (Leaflet
 * coordinates) build on these in `map/map-math.ts`.
 * 
 * @module tile-coords
 */

// ============================================================================
// Types
// ============================================================================

/** Basic tile coordinates (for runtime use at max zoom) */
export interface SimpleTileCoords {
    tileX: number;
    tileZ: number;
}

// ============================================================================
// Tile Coordinate Calculations
// ============================================================================

/**
 * Calculate tile coordinates from Minecraft world coordinates at maximum zoom.
 * At max zoom (zoom 8), each tile covers exactly tileSize blocks (512).
 * 
 * @param x - Minecraft X coordinate
 * @param z - Minecraft Z coordinate
 * @param tileSize - Size of tiles in blocks (default 512)
 * @returns Tile coordinates { tileX, tileZ }
 * 
 * @example
 * getTileCoords(600, -100) // { tileX: 1, tileZ: -1 }
 * getTileCoords(0, 0) // { tileX: 0, tileZ: 0 }
 * getTileCoords(511, 511) // { tileX: 0, tileZ: 0 }
 * getTileCoords(512, 512) // { tileX: 1, tileZ: 1 }
 */
export function getTileCoords(x: number, z: number, tileSize = 512): Readonly<SimpleTileCoords> {
    return {
        tileX: Math.floor(x / tileSize),
        tileZ: Math.floor(z / tileSize)
    };
}

// ============================================================================
// Tile Boundary Calculations
// ============================================================================

/**
 * Calculate the world coordinate boundaries of a tile.
 * 
 * @param tileX - Tile X coordinate
 * @param tileZ - Tile Z coordinate
 * @param blocksPerTile - Blocks covered by this tile (512 for zoom 8, 8192 for zoom 4)
 * @returns Tile boundaries { west, east, north, south }
 * 
 * @example
 * getTileBounds(0, 0, 512) // { west: 0, east: 512, north: 0, south: 512 }
 * getTileBounds(1, -1, 512) // { west: 512, east: 1024, north: -512, south: 0 }
 */
export function getTileBounds(
    tileX: number,
    tileZ: number,
    blocksPerTile: number
): Readonly<{ west: number; east: number; north: number; south: number }> {
    return {
        west: tileX * blocksPerTile,
        east: (tileX + 1) * blocksPerTile,
        north: tileZ * blocksPerTile,
        south: (tileZ + 1) * blocksPerTile
    };
}

/**
 * Check if a world coordinate falls within a tile.
 * 
 * @param x - Minecraft X coordinate
 * @param z - Minecraft Z coordinate
 * @param tileX - Tile X coordinate
 * @param tileZ - Tile Z coordinate
 * @param blocksPerTile - Blocks per tile
 * @returns true if (x, z) is within the tile
 */
export function isCoordInTile(
    x: number,
    z: number,
    tileX: number,
    tileZ: number,
    blocksPerTile: number
): boolean {
    const bounds = getTileBounds(tileX, tileZ, blocksPerTile);
    return x >= bounds.west && x < bounds.east && z >= bounds.north && z < bounds.south;
}
