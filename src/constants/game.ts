/**
 * Facts of the game and the server: world identifiers, the chat's length limit, the admin shops' owner.
 *
 * @module constants/game
 */

/** Minecraft world/dimension identifiers */
export const WORLDS = {
    OVERWORLD: 'overworld',
    NETHER: 'the_nether',
    END: 'the_end',
    /** Nether coordinate ratio (nether * 8 = overworld) */
    NETHER_RATIO: 8,
} as const;

/** Longest message Minecraft's chat accepts, in characters */
export const MINECRAFT_CHAT_MAX_LENGTH = 256;

/**
 * Shop owner of the admin shops (the server's spawn villagers). The shops
 * Worker renames the mapper's `##ADMIN##` to this; workers/shops/admin-shops.ts
 * has its own copy (it can't import from src), so the two must match. The space
 * means no player can have this name.
 */
export const ADMIN_SHOP_OWNER = 'Server Admins';
