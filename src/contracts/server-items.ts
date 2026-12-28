/**
 * What makes an item the server's (ADR-057 §2): a vanilla client can only
 * rename an item, so lore, an enchantment on an item that can't carry one (a
 * glint), a level above the game's highest, or custom potion effects is the
 * server's (or a plugin's) doing. A few items exist once per world, or close
 * to it: collectables as they are. Shared by the initial bundle (search
 * lenses), the Collectables view, the Workers and the game mod; zero
 * dependencies so the initial bundle stays free of Valibot (ADR-021).
 *
 * @module contracts/server-items
 */

/**
 * What makes an item the server's: a vanilla client can only rename an item,
 * so lore, an enchantment on an item that can't carry one (a glint), or a
 * level above the game's highest is the server's (or a plugin's) doing. A
 * few items exist once per world, or close to it: collectables as they are.
 * Types are as the shop feed writes them (`NETHERITE_HELMET`)
 */
export const SERVER_ITEM_RULES = {
    /** The game's highest level of each enchantment (Java Edition 26.2), without the `minecraft:` namespace */
    MAX_LEVELS: {
        aqua_affinity: 1, bane_of_arthropods: 5, binding_curse: 1, blast_protection: 4, breach: 4, channeling: 1, density: 5,
        depth_strider: 3, efficiency: 5, feather_falling: 4, fire_aspect: 2, fire_protection: 4, flame: 1, fortune: 3,
        frost_walker: 2, impaling: 5, infinity: 1, knockback: 2, looting: 3, loyalty: 3, luck_of_the_sea: 3, lunge: 3, lure: 3,
        mending: 1, multishot: 1, piercing: 4, power: 5, projectile_protection: 4, protection: 4, punch: 2, quick_charge: 3,
        respiration: 3, riptide: 3, sharpness: 5, silk_touch: 1, smite: 5, soul_speed: 3, sweeping_edge: 3, swift_sneak: 3,
        thorns: 3, unbreaking: 3, vanishing_curse: 1, wind_burst: 3,
    } as Readonly<Record<string, number>>,
    /** Gear, what a player wears or wields: these types, and types ending so */
    GEAR_TYPES: ['BOW', 'CROSSBOW', 'TRIDENT', 'MACE', 'FISHING_ROD', 'SHEARS', 'ELYTRA', 'SHIELD'],
    GEAR_ENDINGS: ['_SWORD', '_AXE', '_PICKAXE', '_SHOVEL', '_HOE', '_SPEAR', '_HELMET', '_CHESTPLATE', '_LEGGINGS', '_BOOTS'],
    /** Besides gear, what can carry enchantments in the game (a plain book is enchanted as an enchanted book) */
    ENCHANTABLE_TYPES: ['FLINT_AND_STEEL', 'BRUSH', 'ENCHANTED_BOOK', 'CARVED_PUMPKIN', 'WOLF_ARMOR', 'COMPASS', 'RECOVERY_COMPASS'],
    ENCHANTABLE_ENDINGS: ['_HORSE_ARMOR', '_ON_A_STICK', '_HEAD', '_SKULL'],
    /** Rare by nature, plain as they are: one per world (the dragon egg); the mod also reports where one is placed */
    RARE_TYPES: ['DRAGON_EGG'],
    /** Potions that can carry custom effects (`potion_contents.custom_effects`, e.g. vote potions) */
    POTION_TYPES: ['POTION', 'SPLASH_POTION', 'LINGERING_POTION'],
    /** Never a collectable: what holds other items, and what has a page of its own (map art) */
    LEFT_OUT_TYPES: ['FILLED_MAP', 'WRITTEN_BOOK'],
    LEFT_OUT_ENDINGS: ['SHULKER_BOX', 'BUNDLE'],
} as const;

/** Why an item is the server's */
export type ServerItemReason = 'lore' | 'glint' | 'over-max' | 'rare' | 'effects';

/** A custom potion effect (`potion_contents.custom_effects`) */
export interface PotionEffect {
    /** Effect id with its namespace, e.g. `minecraft:haste` */
    readonly id: string;
    /** Amplifier: 0 is level I, 1 is II, 252 is 253 */
    readonly amplifier: number;
    /** Duration in ticks (20 ticks = 1 s; -1 = infinite) */
    readonly duration: number;
}

/** What the rules read of an item */
export interface ServerItemFacts {
    readonly type: string;
    readonly lore?: readonly string[] | undefined;
    /** Levels by enchantment, keyed with or without `minecraft:` */
    readonly enchant?: Readonly<Record<string, number>> | undefined;
    /** Custom potion effects (vanilla brewed potions have none) */
    readonly effects?: readonly PotionEffect[] | undefined;
}

/** Minecraft's colour and style codes */
const FORMAT_CODE: Readonly<RegExp> = /§[\da-fk-orx]/giu;

/**
 * Whether a type is one of a list, or ends like one
 * @param type - The item type, upper case
 * @param types - Whole types
 * @param endings - Endings
 * @returns True when it is
 */
function isOf(type: string, types: readonly string[], endings: readonly string[]): boolean {
    return types.includes(type) || endings.some(ending => type.endsWith(ending));
}

/**
 * Whether an item type is gear, what a player wears or wields
 * @param type - As the shop feed writes it
 * @returns True for armour, weapons and tools
 */
export function isGearType(type: string): boolean {
    return isOf(type.toUpperCase(), SERVER_ITEM_RULES.GEAR_TYPES, SERVER_ITEM_RULES.GEAR_ENDINGS);
}

/**
 * Whether an item type is a potion that can carry custom potion effects
 * @param type - As the shop feed writes it
 * @returns True for potion, splash potion and lingering potion
 */
export function isPotionType(type: string): boolean {
    return (SERVER_ITEM_RULES.POTION_TYPES as readonly string[]).includes(type.toUpperCase());
}

/**
 * The enchantments above the game's highest level
 * @param item - The item
 * @returns Them, as `[id without namespace, level]`
 */
export function overMaxLevels(item: ServerItemFacts): readonly (readonly [string, number])[] {
    return Object.entries(item.enchant ?? {})
        .map(([key, level]): readonly [string, number] => [key.replace(/^minecraft:/u, ''), level])
        .filter(([id, level]) => level > (SERVER_ITEM_RULES.MAX_LEVELS[id] ?? Number.POSITIVE_INFINITY));
}

/**
 * Why an item is the server's own
 * @param item - Its type, lore and enchantments
 * @returns The reasons; none for a plain, merely renamed or left out item
 *
 * @example
 * serverItemReasons({ type: 'PAPER', enchant: { 'minecraft:infinity': 69 } }) // ['glint', 'over-max']
 * serverItemReasons({ type: 'DIAMOND_SWORD', enchant: { 'minecraft:sharpness': 5 } }) // []
 */
export function serverItemReasons(item: ServerItemFacts): readonly ServerItemReason[] {
    const type = item.type.toUpperCase();
    if (isOf(type, SERVER_ITEM_RULES.LEFT_OUT_TYPES, SERVER_ITEM_RULES.LEFT_OUT_ENDINGS)) { return []; }
    const enchantable = isGearType(type) || isOf(type, SERVER_ITEM_RULES.ENCHANTABLE_TYPES, SERVER_ITEM_RULES.ENCHANTABLE_ENDINGS);
    const found: readonly (readonly [ServerItemReason, boolean])[] = [
        ['lore', (item.lore ?? []).some(line => line.replaceAll(FORMAT_CODE, '').trim() !== '')],
        ['glint', Object.keys(item.enchant ?? {}).length > 0 && !enchantable],
        ['over-max', overMaxLevels(item).length > 0],
        ['rare', (SERVER_ITEM_RULES.RARE_TYPES as readonly string[]).includes(type)],
        ['effects', isPotionType(type) && (item.effects?.length ?? 0) > 0],
    ];
    return found.filter(([, has]) => has).map(([reason]) => reason);
}
