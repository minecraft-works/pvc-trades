/**
 * Pure formatting and contextual copy actions for right-clicking on the map:
 * empty ground, shops, placed map art, placed collectables, generic places,
 * and online players. Also formats 2D cursor coordinates for hover/touch.
 *
 * @module map/map-context-actions
 */

import type { BookmarkDraft, BookmarkItem } from '../bookmarks/bookmark-item.js';
import { WORLDS } from '../constants/game.js';
import { describeLocation, formatAdvertisement, formatChatMessages, formatCoordinates } from '../trade-share.js';
import { mapCoordsAcrossWorlds } from './dual-map-sync.js';
import type { PlacedMark, ResultShop } from './result-shops.js';
import { getWorldDisplayName, getWorldId } from './worlds.js';

/** Forgiving hit radius (px) around a selected map item for touch long-press / right-click */
export const SELECTED_HIT_RADIUS_PX = 44;

/** What was right-clicked or long-pressed on the map */
export type MapContextTarget =
    | { readonly kind: 'ground'; readonly x: number; readonly z: number; readonly world: string }
    | { readonly kind: 'shop'; readonly shop: ResultShop }
    | { readonly kind: 'bookmark'; readonly bookmark: BookmarkItem }
    | { readonly kind: 'art'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string; readonly draw?: PlacedMark['draw'] | undefined; readonly open?: (() => void) | undefined }
    | { readonly kind: 'collectable'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string }
    | { readonly kind: 'place'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string }
    | { readonly kind: 'player'; readonly name: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string };

/** 2D viewport screen point in CSS pixels */
export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
}

/**
 * Whether two viewport points lie within `radius` pixels of each other
 * @param first - First screen point
 * @param second - Second screen point
 * @param radius - Maximum distance in pixels
 * @returns True when within the hit radius
 */
export function isWithinHitRadius(
    first: ScreenPoint,
    second: ScreenPoint,
    radius = SELECTED_HIT_RADIUS_PX,
): boolean {
    return Math.hypot(first.x - second.x, first.y - second.y) <= radius;
}

/** Icon name for a map context-menu copy button */
type MapCopyActionIcon = 'pin' | 'chat' | 'megaphone' | 'worldOverworld' | 'worldNether';

/** One copy button shown in the map's context menu */
export interface MapCopyAction {
    readonly kind: string;
    readonly icon: MapCopyActionIcon;
    readonly caption: string;
    readonly label: string;
    readonly text: string;
}

/**
 * Format 2D cursor coordinates at the bottom of the map
 * @param worldId - World shown on the map
 * @param x - Minecraft X coordinate
 * @param z - Minecraft Z coordinate
 * @returns E.g. "Overworld: 120, -340"
 */
export function formatCursorCoords(worldId: string, x: number, z: number): string {
    return `${getWorldDisplayName(worldId)}: ${String(Math.round(x))}, ${String(Math.round(z))}`;
}

/**
 * Format both Overworld and Nether 2D coordinates together for split (Double) view
 * @param worldId - World the pointer is currently over
 * @param x - Minecraft X coordinate in `worldId`
 * @param z - Minecraft Z coordinate in `worldId`
 * @returns E.g. "Overworld: 800, -400 · Nether: 100, -50"
 */
export function formatDualCursorCoords(worldId: string, x: number, z: number): string {
    const overworld = mapCoordsAcrossWorlds(x, z, worldId, WORLDS.OVERWORLD);
    const nether = mapCoordsAcrossWorlds(x, z, worldId, WORLDS.NETHER);
    return `Overworld: ${String(Math.round(overworld.x))}, ${String(Math.round(overworld.z))} · Nether: ${String(Math.round(nether.x))}, ${String(Math.round(nether.z))}`;
}

/**
 * Build a 2D Overworld or Nether coordinate copy action from coordinates in `fromWorld`
 * @param fromWorld - World of `(x, z)`
 * @param targetWorld - Destination world (`overworld` or `the_nether`)
 * @param x - Source X coordinate
 * @param z - Source Z coordinate
 * @returns Copy action for `targetWorld` 2D coordinates
 */
function worldCoordsAction(fromWorld: string, targetWorld: typeof WORLDS.OVERWORLD | typeof WORLDS.NETHER, x: number, z: number): MapCopyAction {
    const mapped = mapCoordsAcrossWorlds(x, z, fromWorld, targetWorld);
    const isNetherTarget = targetWorld === WORLDS.NETHER;
    const name = isNetherTarget ? 'Nether' : 'Overworld';
    return {
        kind: `${name.toLowerCase()} location`,
        icon: isNetherTarget ? 'worldNether' : 'worldOverworld',
        caption: name,
        label: `Copy ${name} location`,
        text: `${String(Math.round(mapped.x))} ${String(Math.round(mapped.z))}`,
    };
}

/**
 * Optional counterpart-world copy action (Nether for Overworld targets, Overworld for Nether targets)
 * @param world - Target's world
 * @param x - Target X coordinate
 * @param z - Target Z coordinate
 * @returns Counterpart copy action array (empty for The End)
 */
function counterpartCoordsActions(world: string, x: number, z: number): readonly MapCopyAction[] {
    const worldId = getWorldId(world);
    if (worldId === WORLDS.OVERWORLD) { return [worldCoordsAction(worldId, WORLDS.NETHER, x, z)]; }
    if (worldId === WORLDS.NETHER) { return [worldCoordsAction(worldId, WORLDS.OVERWORLD, x, z)]; }
    return [];
}

/**
 * Describe a shop's name and owner for copying when it has no matching results
 * @param shop - Shop on the map
 * @returns E.g. "Diamond Palace by Alice", "Shop of Alice", or "Shop"
 */
function describeShopLabel(shop: Readonly<Pick<ResultShop, 'shopName' | 'shopOwner'>>): string {
    const { shopName, shopOwner } = shop;
    if (shopName && shopOwner) { return `${shopName} by ${shopOwner}`; }
    return shopName ?? (shopOwner ? `Shop of ${shopOwner}` : 'Shop');
}

/**
 * Classify a map marker's {@link ResultShop} into a contextual target (shop, art, collectable, or generic place)
 * @param shop - Marker's shop or placed item
 * @returns Contextual target for the right-click menu
 */
export function targetFromResultShop(shop: ResultShop): MapContextTarget {
    if (shop.kind === 'place') {
        const coords = { x: shop.x, y: shop.y, z: shop.z, world: shop.world };
        const noun = shop.noun?.[0];
        if (noun === 'picture') {
            return {
                kind: 'art',
                title: shop.shopName ?? 'Map art',
                ...coords,
                ...(shop.draw && { draw: shop.draw }),
                ...(shop.open && { open: shop.open }),
            };
        }
        if (noun === 'collectable') { return { kind: 'collectable', title: shop.shopName ?? 'Collectable', ...coords }; }
        return { kind: 'place', title: shop.shopName ?? 'Place', ...coords };
    }
    return { kind: 'shop', shop };
}

function shopCopyActions(shop: ResultShop): readonly MapCopyAction[] {
    const location: MapCopyAction = {
        kind: 'shop location',
        icon: 'pin',
        caption: 'Location',
        label: 'Copy shop location',
        text: formatCoordinates(shop),
    };
    const counterpart = counterpartCoordsActions(shop.world, shop.x, shop.z);
    if (shop.results.length > 0) {
        return [
            location,
            ...counterpart,
            { kind: 'chat message', icon: 'chat', caption: 'Chat', label: 'Copy chat message', text: formatChatMessages(shop.results) },
            { kind: 'advertisement', icon: 'megaphone', caption: 'Advert', label: 'Copy advertisement', text: formatAdvertisement(shop.results) },
        ];
    }
    return [
        location,
        ...counterpart,
        { kind: 'shop', icon: 'chat', caption: 'Shop', label: 'Copy shop', text: `${describeShopLabel(shop)} at ${describeLocation(shop)}` },
    ];
}

/**
 * Build the contextual copy actions for a map right-click target
 * @param target - What the user right-clicked on the map
 * @returns Copy actions to render in the context menu
 */
export function buildMapCopyActions(target: MapContextTarget): readonly MapCopyAction[] {
    switch (target.kind) {
        case 'ground': {
            const worldId = getWorldId(target.world);
            if (worldId === WORLDS.OVERWORLD || worldId === WORLDS.NETHER) {
                return [
                    worldCoordsAction(worldId, WORLDS.OVERWORLD, target.x, target.z),
                    worldCoordsAction(worldId, WORLDS.NETHER, target.x, target.z),
                ];
            }
            return [{
                kind: 'location',
                icon: 'pin',
                caption: 'Location',
                label: 'Copy location',
                text: `${String(Math.round(target.x))} ${String(Math.round(target.z))}`,
            }];
        }
        case 'shop': {
            return shopCopyActions(target.shop);
        }
        case 'art': {
            return [
                { kind: 'art location', icon: 'pin', caption: 'Location', label: 'Copy art location', text: formatCoordinates(target) },
                ...counterpartCoordsActions(target.world, target.x, target.z),
                { kind: 'art', icon: 'chat', caption: 'Art', label: 'Copy art', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'collectable': {
            return [
                { kind: 'collectable location', icon: 'pin', caption: 'Location', label: 'Copy collectable location', text: formatCoordinates(target) },
                ...counterpartCoordsActions(target.world, target.x, target.z),
                { kind: 'collectable', icon: 'chat', caption: 'Collectable', label: 'Copy collectable', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'place': {
            return [
                { kind: 'place location', icon: 'pin', caption: 'Location', label: 'Copy place location', text: formatCoordinates(target) },
                ...counterpartCoordsActions(target.world, target.x, target.z),
                { kind: 'place', icon: 'chat', caption: 'Place', label: 'Copy place', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'bookmark': {
            const { bookmark } = target;
            return [
                { kind: 'bookmark location', icon: 'pin', caption: 'Location', label: 'Copy bookmark location', text: formatCoordinates(bookmark) },
                ...counterpartCoordsActions(bookmark.world, bookmark.x, bookmark.z),
            ];
        }
        case 'player': {
            const rounded = { x: Math.round(target.x), y: Math.round(target.y), z: Math.round(target.z), world: target.world };
            return [
                { kind: 'player location', icon: 'pin', caption: 'Location', label: 'Copy player location', text: formatCoordinates(rounded) },
                ...counterpartCoordsActions(target.world, target.x, target.z),
                { kind: 'player', icon: 'chat', caption: 'Player', label: 'Copy player', text: `${target.name} at ${describeLocation(rounded)}` },
            ];
        }
    }
}

/**
 * Convert a right-clicked map target into a prefilled bookmark draft for the
 * Bookmarks dialog (with `y` when the target has elevation, omitted for 2D ground)
 * @param target - Right-clicked map target
 * @returns Prefilled draft, or undefined when the world is unknown
 */
export function bookmarkDraftFromTarget(target: MapContextTarget): BookmarkDraft | undefined {
    if (target.kind === 'bookmark') { return undefined; }
    const rawWorld = target.kind === 'shop' ? target.shop.world : target.world;
    const world = getWorldId(rawWorld);
    switch (target.kind) {
        case 'ground': {
            return { world, x: Math.round(target.x), z: Math.round(target.z) };
        }
        case 'shop': {
            const { shop } = target;
            return { world, x: Math.round(shop.x), y: Math.round(shop.y), z: Math.round(shop.z), ...(shop.shopName !== undefined && { label: shop.shopName }) };
        }
        case 'art':
        case 'collectable':
        case 'place': {
            return { world, x: Math.round(target.x), y: Math.round(target.y), z: Math.round(target.z), label: target.title };
        }
        case 'player': {
            return { world, x: Math.round(target.x), y: Math.round(target.y), z: Math.round(target.z), label: target.name };
        }
    }
}
