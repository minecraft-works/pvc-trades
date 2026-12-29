/**
 * Pure personal bookmark model, geometric emissive colour mapping, and display
 * formatting. Stored in `BookmarksStore` and synced via `bookmarks`.
 *
 * @module bookmarks/bookmark-item
 */

import type { WorldId } from '../contracts/primitives.js';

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
