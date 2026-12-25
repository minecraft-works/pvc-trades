/**
 * The shops reported from the game (`reportedAt`, ADR-048) that stand at the
 * place of a player shop are left out: the game mod can't tell a server shop
 * from a player's, so such a report would list the player's shop a second
 * time, as an admin shop. Done here, in the pipeline that reads every shop
 * anyway, not in the shops Worker, which never parses the shop list (ADR-040).
 *
 * @module data-loader/reported-shop-places
 */

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { parseLocation } from '../library.js';
import { getWorldId } from '../map/worlds.js';

/** A shop at most this far (blocks, in x and z) stands at the same place */
const SAME_PLACE_XZ = 1;
/** …and this far in height */
const SAME_PLACE_Y = 2;

/** What the check reads of a shop of the feed */
interface FeedShop {
    readonly shopOwner?: string | undefined;
    readonly location: string;
    readonly world: string;
}

const blockKey = (x: number, y: number, z: number, world: string): string =>
    `${String(x)},${String(y)},${String(z)},${world}`;

/**
 * The shop's block and world
 * @param shop - A shop of the feed
 * @returns Its block coordinates and world id
 */
function blockOf(shop: Readonly<FeedShop>): Readonly<{ x: number; y: number; z: number; world: string }> {
    const { x, y, z } = parseLocation(shop.location);
    return { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z), world: getWorldId(shop.world) };
}

/** Every block offset that is the same place: within a block, two in height */
const SAME_PLACE_OFFSETS: readonly (readonly [number, number, number])[] = Array.from(
    { length: (2 * SAME_PLACE_XZ + 1) ** 2 * (2 * SAME_PLACE_Y + 1) },
    (_, index): readonly [number, number, number] => {
        const width = 2 * SAME_PLACE_XZ + 1;
        const height = 2 * SAME_PLACE_Y + 1;
        return [
            (index % width) - SAME_PLACE_XZ,
            (Math.floor(index / width) % height) - SAME_PLACE_Y,
            Math.floor(index / (width * height)) - SAME_PLACE_XZ,
        ];
    },
);

/**
 * Whether a player shop stands within a block (two in height) of a place
 * @param players - The player shops' blocks
 * @param shop - The shop
 * @returns True when one does
 */
function atPlayerShop(players: ReadonlySet<string>, shop: Readonly<FeedShop>): boolean {
    const { x, y, z, world } = blockOf(shop);
    return SAME_PLACE_OFFSETS.some(([dx, dy, dz]) => players.has(blockKey(x + dx, y + dy, z + dz, world)));
}
/**
 * The shops without those reported from the game at the place of a player shop
 * @param shops - The feed's shops: the map server's player shops and the admin shops
 * @returns The shops to process, in their order
 */
export function withoutReportedAtPlayerShops<T extends Readonly<FeedShop>>(shops: readonly T[]): readonly T[] {
    const isReported = (shop: T): boolean => 'reportedAt' in shop;
    if (!shops.some(shop => isReported(shop))) { return [...shops]; }
    const players = new Set(shops
        .filter(shop => !isReported(shop) && shop.shopOwner !== ADMIN_SHOP_OWNER)
        .map((shop) => {
            const { x, y, z, world } = blockOf(shop);
            return blockKey(x, y, z, world);
        }));
    return shops.filter(shop => !isReported(shop) || !atPlayerShop(players, shop));
}
