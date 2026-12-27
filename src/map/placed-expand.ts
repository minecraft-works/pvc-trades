/**
 * Expanding stacked placed tiles (collectables and map art) into a compact,
 * centered grid when the map is zoomed in closely enough (16+ px/block). Pure.
 *
 * @module map/placed-expand
 */

/** Minimum zoom at which stacked placed tiles expand in place (16 px/block, matching GROUP_MAX_ZOOM) */
export const EXPAND_MIN_ZOOM = 4;

/** Maximum tiles expanded in place per stack; any beyond this stay stacked behind the last tile */
export const MAX_EXPAND_TILES = 16;

/** Pixel offset from a stack's anchor for one expanded tile */
export interface ExpandedSlot {
    readonly dx: number;
    readonly dy: number;
    /** Remaining items still hidden behind this tile (only > 0 on the last slot when capped) */
    readonly behind: number;
}

/**
 * Compute centered grid offsets (in screen pixels) for expanding a stacked group
 * of `count` placed tiles. Each row is horizontally centered on the anchor.
 * When `count` exceeds `maxExpand`, the first `maxExpand` tiles expand and the
 * remainder stay stacked behind the last tile.
 * @param count - Total items in the overlapping group
 * @param stepPx - Centre-to-centre spacing between expanded tiles, in pixels
 * @param maxExpand - Maximum tiles to expand in place
 * @returns One slot per shown tile, in input order
 */
export function expandGridOffsets(count: number, stepPx: number, maxExpand = MAX_EXPAND_TILES): readonly ExpandedSlot[] {
    if (count <= 0) { return []; }
    if (count === 1 || maxExpand <= 1) { return [{ dx: 0, dy: 0, behind: Math.max(0, count - 1) }]; }
    const shown = Math.min(count, maxExpand);
    const cols = Math.ceil(Math.sqrt(shown));
    const rows = Math.ceil(shown / cols);
    const slots: ExpandedSlot[] = [];
    for (let index = 0; index < shown; index++) {
        const row = Math.floor(index / cols);
        const col = index % cols;
        const colsInRow = row === rows - 1 ? shown - row * cols : cols;
        const dx = (col - (colsInRow - 1) / 2) * stepPx;
        const dy = (row - (rows - 1) / 2) * stepPx;
        const behind = index === shown - 1 ? count - shown : 0;
        slots.push({ dx, dy, behind });
    }
    return slots;
}
