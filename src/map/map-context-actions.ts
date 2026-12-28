/**
 * Pure formatting and contextual copy actions for right-clicking on the map:
 * empty ground, shops, placed map art, placed collectables, generic places,
 * and online players. Also formats 2D cursor coordinates for hover/touch.
 *
 * @module map/map-context-actions
 */

import { describeLocation, formatAdvertisement, formatChatMessages, formatCoordinates } from '../trade-share.js';
import type { ResultShop } from './result-shops.js';
import { getWorldDisplayName } from './worlds.js';

/** What was right-clicked or long-pressed on the map */
export type MapContextTarget =
    | { readonly kind: 'ground'; readonly x: number; readonly z: number; readonly world: string }
    | { readonly kind: 'shop'; readonly shop: ResultShop }
    | { readonly kind: 'art'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string }
    | { readonly kind: 'collectable'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string }
    | { readonly kind: 'place'; readonly title: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string }
    | { readonly kind: 'player'; readonly name: string; readonly x: number; readonly y: number; readonly z: number; readonly world: string };

/** One copy button shown in the map's context menu */
export interface MapCopyAction {
    readonly kind: string;
    readonly icon: 'pin' | 'chat' | 'megaphone';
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
        if (noun === 'picture') { return { kind: 'art', title: shop.shopName ?? 'Map art', ...coords }; }
        if (noun === 'collectable') { return { kind: 'collectable', title: shop.shopName ?? 'Collectable', ...coords }; }
        return { kind: 'place', title: shop.shopName ?? 'Place', ...coords };
    }
    return { kind: 'shop', shop };
}

/**
 * Build the contextual copy actions for a map right-click target
 * @param target - What the user right-clicked on the map
 * @returns Copy actions to render in the context menu
 */
export function buildMapCopyActions(target: MapContextTarget): readonly MapCopyAction[] {
    switch (target.kind) {
        case 'ground': {
            return [{
                kind: 'location',
                icon: 'pin',
                caption: 'Location',
                label: 'Copy location',
                text: `${String(Math.round(target.x))} ${String(Math.round(target.z))}`,
            }];
        }
        case 'shop': {
            const { shop } = target;
            const location: MapCopyAction = {
                kind: 'shop location',
                icon: 'pin',
                caption: 'Location',
                label: 'Copy shop location',
                text: formatCoordinates(shop),
            };
            if (shop.results.length > 0) {
                return [
                    location,
                    { kind: 'chat message', icon: 'chat', caption: 'Chat', label: 'Copy chat message', text: formatChatMessages(shop.results) },
                    { kind: 'advertisement', icon: 'megaphone', caption: 'Advert', label: 'Copy advertisement', text: formatAdvertisement(shop.results) },
                ];
            }
            return [
                location,
                { kind: 'shop', icon: 'chat', caption: 'Shop', label: 'Copy shop', text: `${describeShopLabel(shop)} at ${describeLocation(shop)}` },
            ];
        }
        case 'art': {
            return [
                { kind: 'art location', icon: 'pin', caption: 'Location', label: 'Copy art location', text: formatCoordinates(target) },
                { kind: 'art', icon: 'chat', caption: 'Art', label: 'Copy art', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'collectable': {
            return [
                { kind: 'collectable location', icon: 'pin', caption: 'Location', label: 'Copy collectable location', text: formatCoordinates(target) },
                { kind: 'collectable', icon: 'chat', caption: 'Collectable', label: 'Copy collectable', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'place': {
            return [
                { kind: 'place location', icon: 'pin', caption: 'Location', label: 'Copy place location', text: formatCoordinates(target) },
                { kind: 'place', icon: 'chat', caption: 'Place', label: 'Copy place', text: `${target.title} at ${describeLocation(target)}` },
            ];
        }
        case 'player': {
            const rounded = { x: Math.round(target.x), y: Math.round(target.y), z: Math.round(target.z), world: target.world };
            return [
                { kind: 'player location', icon: 'pin', caption: 'Location', label: 'Copy player location', text: formatCoordinates(rounded) },
                { kind: 'player', icon: 'chat', caption: 'Player', label: 'Copy player', text: `${target.name} at ${describeLocation(rounded)}` },
            ];
        }
    }
}
