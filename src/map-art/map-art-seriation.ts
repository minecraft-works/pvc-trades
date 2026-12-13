/**
 * A path through items by their distances (ADR-049 section 14): from the
 * first, each time the nearest not yet visited, then shortened by 2-opt with
 * neighbour lists (a stretch is reversed only when it may start after an
 * item and end at one of that item's nearest others: as good here as trying
 * every pair, and far faster). Pure; lazy, with the Map Art page.
 *
 * @module map-art/map-art-seriation
 */

/** Most improvement passes of 2-opt */
const MAX_PASSES = 50;

/** How many of each item's nearest others 2-opt tries */
const NEIGHBOURS = 10;

/** A gain smaller than this is rounding */
const EPSILON = 1e-6;

/** Distances between items: `count × count`, row by row */
interface Distances {
    readonly matrix: Float32Array;
    readonly count: number;
}

/** A path being shortened */
interface PathState extends Distances {
    /** Items in visiting order */
    readonly path: Int32Array;
    /** Each item's place on the path */
    readonly position: Int32Array;
    /** Each item's nearest others, `size` per item, nearest first */
    readonly near: Int32Array;
    readonly size: number;
}

/**
 * The distance between two items
 * @param distances - The distances
 * @param a - An item
 * @param b - Another
 * @returns Their distance
 */
function between(distances: Distances, a: number, b: number): number {
    return distances.matrix[a * distances.count + b] ?? 0;
}

/**
 * A path from the first item, each time to the nearest not yet visited
 * @param distances - The distances
 * @returns Items in visiting order
 */
function nearestNeighbourPath(distances: Distances): Int32Array {
    const { count } = distances;
    const visited = new Uint8Array(count);
    const path = new Int32Array(count);
    visited[0] = 1;
    for (let step = 1; step < count; step++) {
        const from = path[step - 1] ?? 0;
        let [best, bestDistance] = [0, Number.POSITIVE_INFINITY];
        for (let to = 0; to < count; to++) {
            const value = between(distances, from, to);
            if (!visited[to] && value < bestDistance) { [best, bestDistance] = [to, value]; }
        }
        path[step] = best;
        visited[best] = 1;
    }
    return path;
}

/**
 * An item's nearest others
 * @param distances - The distances
 * @param item - The item
 * @param size - How many
 * @returns Them, nearest first
 */
function nearestOf(distances: Distances, item: number, size: number): readonly number[] {
    const best: number[] = [];
    for (let other = 0; other < distances.count; other++) {
        const value = between(distances, item, other);
        if (other === item || (best.length === size && value >= between(distances, item, best.at(-1) ?? 0))) { continue; }
        const at = best.findIndex(kept => value < between(distances, item, kept));
        best.splice(at === -1 ? best.length : at, 0, other);
        if (best.length > size) { best.pop(); }
    }
    return best;
}

/**
 * Where reversing the path from a place on shortens it
 * @param state - The path
 * @param start - The first place reversed
 * @returns The last place reversed, or -1 when no stretch from here shortens it
 */
function shorterStretch(state: PathState, start: number): number {
    const [before, first] = [state.path[start - 1] ?? 0, state.path[start] ?? 0];
    const current = between(state, before, first);
    for (let rank = 0; rank < state.size; rank++) {
        const last = state.near[before * state.size + rank] ?? 0;
        // The others are farther still: no stretch from here gains
        if (between(state, before, last) >= current) { return -1; }
        const end = state.position[last] ?? 0;
        const after = end + 1 < state.count ? state.path[end + 1] ?? 0 : -1;
        const gain = current - between(state, before, last) + (after < 0 ? 0 : between(state, last, after) - between(state, first, after));
        if (end > start && gain > EPSILON) { return end; }
    }
    return -1;
}

/**
 * Shorten a path by reversing stretches of it, keeping its start
 * @param state - The path; changed in place
 */
function twoOpt(state: PathState): void {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
        let improved = false;
        for (let start = 1; start < state.count - 1; start++) {
            const end = shorterStretch(state, start);
            if (end < 0) { continue; }
            state.path.subarray(start, end + 1).reverse();
            for (let at = start; at <= end; at++) { state.position[state.path[at] ?? 0] = at; }
            improved = true;
        }
        if (!improved) { return; }
    }
}

/**
 * A short path through every item, from the first
 * @param matrix - Distances, `count × count`, row by row
 * @param count - Items
 * @returns Items in visiting order
 */
export function shortPath(matrix: Float32Array, count: number): Int32Array {
    const distances = { matrix, count };
    const path = nearestNeighbourPath(distances);
    const size = Math.min(NEIGHBOURS, count - 1);
    if (size < 1) { return path; }
    const near = new Int32Array(count * size);
    for (let item = 0; item < count; item++) { near.set(nearestOf(distances, item, size), item * size); }
    const position = new Int32Array(count);
    for (const [at, item] of path.entries()) { position[item] = at; }
    twoOpt({ ...distances, path, position, near, size });
    return path;
}
