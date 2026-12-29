/**
 * Pure personal bookmark model, geometric emissive colour mapping, and display
 * formatting. Stored in `BookmarksStore` and synced via `bookmarks`.
 *
 * @module bookmarks/bookmark-item
 */

import type { WorldId } from '../contracts/primitives.js';

/** Worlds that can hold a linked portal coordinate */
export type LinkedWorldId = 'overworld' | 'the_nether';

/** Optional linked coordinate in the opposite dimension (Overworld ↔ Nether) */
export interface BookmarkLinked {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: LinkedWorldId;
}

/** A saved personal bookmark */
export interface BookmarkItem {
    /** Opaque stable identifier (sync key) */
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: WorldId;
    /** Optional user-defined label (trimmed; omitted when empty) */
    readonly label?: string | undefined;
    /** Emissive hex colour `#rrggbb` */
    readonly color: string;
    /** Creation timestamp (ms since epoch) */
    readonly addedAt: number;
    /** Managed on the web: when true, hidden from map and in-game HUD while kept in the list */
    readonly disabled?: boolean | undefined;
    /** Optional linked coordinate in the opposite dimension (Overworld ↔ Nether) */
    readonly linked?: BookmarkLinked | undefined;
}

/** Input for creating a new bookmark (id, addedAt and color optional) */
export interface BookmarkInput {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: WorldId;
    readonly label?: string | undefined;
    readonly color?: string | undefined;
    readonly disabled?: boolean | undefined;
    readonly linked?: BookmarkLinked | undefined;
}

/** Prefill values when opening the Bookmarks dialog from a map right-click */
export interface BookmarkDraft {
    readonly x: number;
    readonly y?: number | undefined;
    readonly z: number;
    readonly world: WorldId;
    readonly label?: string | undefined;
}

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 12;
const NETHER_SCALE = 8;
const DISTANCE_FALLOFF = 3000;

/**
 * Whether a string is a valid lowercase 6-digit hex colour `#rrggbb`
 * @param color - Candidate colour string
 * @returns True if valid
 */
export function isValidHexColor(color: string): boolean {
    return /^#[0-9a-f]{6}$/u.test(color);
}

/**
 * Normalize a hex colour to lowercase `#rrggbb`, or return undefined when invalid
 * @param color - Candidate colour string
 * @returns Lowercase `#rrggbb` or undefined
 */
export function normalizeBookmarkColor(color: string): string | undefined {
    const lower = color.trim().toLowerCase();
    return isValidHexColor(lower) ? lower : undefined;
}

/**
 * RGB triple for one 60° HSL sector
 * @param sector - Sector index 0..5
 * @param chroma - Chroma value
 * @param secondary - Secondary channel value
 * @returns `[r, g, b]` before lightness match
 */
function hslSectorRgb(sector: number, chroma: number, secondary: number): readonly [number, number, number] {
    switch (sector) {
        case 0: { return [chroma, secondary, 0]; }
        case 1: { return [secondary, chroma, 0]; }
        case 2: { return [0, chroma, secondary]; }
        case 3: { return [0, secondary, chroma]; }
        case 4: { return [secondary, 0, chroma]; }
        default: { return [chroma, 0, secondary]; }
    }
}

/**
 * Convert HSL (h in [0, 360), s in [0, 1], l in [0, 1]) to lowercase `#rrggbb`
 * @param hue - Hue in degrees
 * @param saturation - Saturation 0..1
 * @param lightness - Lightness 0..1
 * @returns Hex colour string
 */
export function hslToHex(hue: number, saturation: number, lightness: number): string {
    const h = ((hue % 360) + 360) % 360;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const secondary = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
    const match = lightness - chroma / 2;
    const [r, g, b] = hslSectorRgb(Math.floor(h / 60), chroma, secondary);
    const byte = (channel: number): string => Math.round((channel + match) * 255).toString(16).padStart(2, '0');
    return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/**
 * Compute a deterministic, vivid, emissive `#rrggbb` colour from world
 * coordinates so nearby places share closely related colours and linked
 * Nether/Overworld portals share the same colour:
 * - Hue follows the compass angle around `(0, 0)` (Nether scaled ×8).
 * - Saturation stays high (0.92) and lightness shifts smoothly with distance
 *   from spawn (`0.68` near spawn to `0.56` far out) so every colour glows.
 * @param x - Block X coordinate
 * @param z - Block Z coordinate
 * @param world - Dimension id
 * @returns Lowercase `#rrggbb` colour
 */
export function colorForCoords(x: number, z: number, world: WorldId): string {
    const scale = world === 'the_nether' ? NETHER_SCALE : 1;
    const ox = x * scale;
    const oz = z * scale;
    const angle = (Math.atan2(oz, ox) * 180) / Math.PI;
    const hue = (angle + 360) % 360;
    const distance = Math.hypot(ox, oz);
    const lightness = 0.68 - 0.12 * (1 - Math.exp(-distance / DISTANCE_FALLOFF));
    return hslToHex(hue, 0.92, lightness);
}

/**
 * Generate an opaque URL-safe bookmark id (`bm_<12 chars>`)
 * @param random - Random source in `[0, 1)` (injectable for tests)
 * @returns Bookmark id
 */
export function createBookmarkId(random: () => number = Math.random): string {
    const suffix = Array.from({ length: ID_LENGTH }, () => ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)] ?? '0').join('');
    return `bm_${suffix}`;
}

/**
 * Display name for a bookmark: its label if non-empty, otherwise its coordinates
 * @param bookmark - Bookmark item
 * @returns Display label
 */
export function bookmarkDisplayLabel(bookmark: Pick<BookmarkItem, 'label' | 'x' | 'y' | 'z'>): string {
    const trimmed = bookmark.label?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : `${String(bookmark.x)}, ${String(bookmark.y)}, ${String(bookmark.z)}`;
}

/**
 * Whether a bookmark is active (not disabled)
 * @param bookmark - Bookmark item
 * @returns True when shown on the map and in-game
 */
export function isBookmarkEnabled(bookmark: Pick<BookmarkItem, 'disabled'>): boolean {
    return bookmark.disabled !== true;
}

/**
 * The opposite dimension that can be linked to `world` (Overworld ↔ Nether; End has none)
 * @param world - Primary dimension id
 * @returns Opposite dimension id, or undefined for the End
 */
export function linkedWorldFor(world: WorldId): LinkedWorldId | undefined {
    if (world === 'overworld') { return 'the_nether'; }
    if (world === 'the_nether') { return 'overworld'; }
    return undefined;
}

/**
 * Ideal Nether/Overworld portal coordinate (÷8 / ×8) for prefilling a linked coordinate
 * @param x - Primary block X
 * @param y - Primary block Y
 * @param z - Primary block Z
 * @param world - Primary dimension id
 * @returns Suggested linked coordinate, or undefined for the End
 */
export function idealLinkedCoords(x: number, y: number, z: number, world: WorldId): BookmarkLinked | undefined {
    const target = linkedWorldFor(world);
    if (!target) { return undefined; }
    if (target === 'the_nether') {
        return { x: Math.round(x / NETHER_SCALE), y: Math.round(y), z: Math.round(z / NETHER_SCALE), world: target };
    }
    return { x: Math.round(x * NETHER_SCALE), y: Math.round(y), z: Math.round(z * NETHER_SCALE), world: target };
}

/**
 * Resolve a bookmark's coordinates in `worldId` (primary or optional linked portal coordinate)
 * @param bookmark - Bookmark item
 * @param worldId - Viewed dimension id
 * @returns Coordinates in `worldId` with `isLinked` flag, or undefined if absent in that world
 */
export function bookmarkCoordsInWorld(
    bookmark: Pick<BookmarkItem, 'x' | 'y' | 'z' | 'world' | 'linked'>,
    worldId: string,
): { readonly x: number; readonly y: number; readonly z: number; readonly world: WorldId; readonly isLinked: boolean } | undefined {
    if (bookmark.world === worldId) {
        return { x: bookmark.x, y: bookmark.y, z: bookmark.z, world: bookmark.world, isLinked: false };
    }
    if (bookmark.linked?.world === worldId) {
        return { x: bookmark.linked.x, y: bookmark.linked.y, z: bookmark.linked.z, world: bookmark.linked.world, isLinked: true };
    }
    return undefined;
}

const MAX_MERGED_LABEL = 80;

/**
 * Merge two optional bookmark labels when linking an Overworld and Nether bookmark
 * @param overworldLabel - Overworld bookmark's label
 * @param netherLabel - Nether bookmark's label
 * @returns Merged label, or undefined when both are empty
 */
export function mergeBookmarkLabels(overworldLabel: string | undefined, netherLabel: string | undefined): string | undefined {
    const a = overworldLabel?.trim() ?? '';
    const b = netherLabel?.trim() ?? '';
    if (a === '' && b === '') { return undefined; }
    if (a === '') { return b.slice(0, MAX_MERGED_LABEL); }
    if (b === '' || a.toLowerCase() === b.toLowerCase()) { return a.slice(0, MAX_MERGED_LABEL); }
    return `${a} / ${b}`.slice(0, MAX_MERGED_LABEL);
}

function orderOverworldNether(first: BookmarkItem, second: BookmarkItem): readonly [BookmarkItem, BookmarkItem] | undefined {
    if (first.world === 'overworld' && second.world === 'the_nether') { return [first, second]; }
    if (first.world === 'the_nether' && second.world === 'overworld') { return [second, first]; }
    return undefined;
}

/**
 * Link an Overworld bookmark and a Nether bookmark into one combined bookmark:
 * keeps the Overworld bookmark's id, coordinates, and Overworld colour, stores
 * the Nether bookmark's coordinates in `linked`, and merges their labels.
 * @param first - First bookmark
 * @param second - Second bookmark
 * @returns Merged bookmark and the id of the consumed bookmark to remove, or undefined if not an Overworld+Nether pair
 */
export function linkBookmarks(
    first: BookmarkItem,
    second: BookmarkItem,
): { readonly merged: BookmarkItem; readonly removedId: string } | undefined {
    if (first.id === second.id || first.linked !== undefined || second.linked !== undefined) { return undefined; }
    const pair = orderOverworldNether(first, second);
    if (!pair) { return undefined; }
    const [overworld, nether] = pair;
    const label = mergeBookmarkLabels(overworld.label, nether.label);
    const merged: BookmarkItem = {
        id: overworld.id,
        x: overworld.x,
        y: overworld.y,
        z: overworld.z,
        world: 'overworld',
        color: colorForCoords(overworld.x, overworld.z, 'overworld'),
        addedAt: Math.max(overworld.addedAt, nether.addedAt),
        ...(label !== undefined && { label }),
        ...(overworld.disabled === true && nether.disabled === true && { disabled: true }),
        linked: { x: nether.x, y: nether.y, z: nether.z, world: 'the_nether' },
    };
    return { merged, removedId: nether.id };
}

/**
 * Split a linked bookmark back into two standalone bookmarks (primary + opposite world)
 * @param item - Linked bookmark
 * @param newId - Id for the newly split-off bookmark
 * @returns The updated primary bookmark (without `linked`) and the split-off bookmark, or undefined if not linked
 */
export function unlinkBookmark(
    item: BookmarkItem,
    newId: string,
): { readonly primary: BookmarkItem; readonly detached: BookmarkItem } | undefined {
    if (!item.linked) { return undefined; }
    const { linked, ...rest } = item;
    const primary: BookmarkItem = { ...rest, color: colorForCoords(item.x, item.z, item.world) };
    const detached: BookmarkItem = {
        id: newId,
        x: linked.x,
        y: linked.y,
        z: linked.z,
        world: linked.world,
        color: colorForCoords(linked.x, linked.z, linked.world),
        addedAt: item.addedAt,
        ...(item.label !== undefined && { label: item.label }),
        ...(item.disabled === true && { disabled: true }),
    };
    return { primary, detached };
}

/**
 * Unlinked bookmarks in the opposite dimension that can be linked with `source`,
 * sorted closest-first to the ideal ÷8 / ×8 portal coordinates
 * @param source - Bookmark being linked
 * @param all - All bookmarks
 * @returns Candidate bookmarks sorted by proximity
 */
export function linkableBookmarksFor(source: BookmarkItem, all: readonly BookmarkItem[]): readonly BookmarkItem[] {
    const targetWorld = linkedWorldFor(source.world);
    if (!targetWorld || source.linked !== undefined) { return []; }
    const ideal = idealLinkedCoords(source.x, source.y, source.z, source.world);
    const candidates = all.filter(item => item.id !== source.id && item.world === targetWorld && item.linked === undefined);
    if (!ideal) { return candidates; }
    return candidates.toSorted((a, b) => Math.hypot(a.x - ideal.x, a.z - ideal.z) - Math.hypot(b.x - ideal.x, b.z - ideal.z));
}
