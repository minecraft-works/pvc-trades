/**
 * Collectables the game mod sees (ADR-057 section 6, docs/sync-protocol.md
 * "What the mod does"): the server's own items in the player's inventory,
 * chests and trade windows, in item frames and item displays, and the rare
 * blocks placed in the world (a dragon egg on its pedestal), which the
 * mod reports to the sync Worker (`POST /collectables`); the history Worker
 * lists the published ones (`GET /collectables`) for the Collectables page.
 * Also what makes an item the server's ({@link serverItemReasons}), the same
 * on the page, in the Worker and in the mod. A contract (ADR-051).
 *
 * @module contracts/collectables
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Integer, Name128, WORLD_IDS } from './primitives.js';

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

/** An item type as the shop feed writes it */
const ItemTypeSchema = v.pipe(v.string(), v.regex(/^[A-Z\d_]{1,64}$/u));

/** An enchantment's id with its namespace, as the shop feed writes it */
const EnchantmentIdSchema = v.pipe(v.string(), v.regex(/^[a-z\d_.-]+:[a-z\d_./-]{1,64}$/u));

/** A custom potion effect as the mod reads it from `potion_contents.custom_effects` */
const PotionEffectSchema = v.object({
    id: EnchantmentIdSchema,
    amplifier: v.pipe(Integer, v.minValue(0), v.maxValue(255)),
    duration: v.pipe(Integer, v.minValue(-1), v.maxValue(72_000_000)),
});

/** An item as the mod saw it: what the shop feed would say of it */
const CollectableItemSchema = v.object({
    type: ItemTypeSchema,
    /** Its custom name as plain text; empty for none */
    name: v.optional(Name128, ''),
    /** Its lore, a line each, with the game's `§` colour codes */
    lore: v.optional(v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(SYNC_LIMITS.MAX_LORE_LINE_CHARS))),
        v.maxLength(SYNC_LIMITS.MAX_LORE_LINES),
    ), []),
    /** Its enchantments (an enchanted book's stored ones), by id with namespace */
    enchant: v.optional(v.record(EnchantmentIdSchema, v.pipe(Integer, v.minValue(1), v.maxValue(255))), {}),
    /** Custom potion effects (vote potions and other server potions); empty for none */
    effects: v.optional(v.pipe(v.array(PotionEffectSchema), v.maxLength(SYNC_LIMITS.MAX_EFFECTS)), []),
    /** Potion liquid RGB colour (0x000000–0xFFFFFF), from `potion_contents` */
    color: v.optional(v.pipe(Integer, v.minValue(0), v.maxValue(0xFF_FF_FF))),
});

/** A block in a world: where an item frame or item display is, or a rare block is placed */
const PlaceSchema = v.object({ x: BlockXZ, y: BlockY, z: BlockXZ, world: v.picklist(WORLD_IDS) });

/**
 * Body of `POST /collectables`: the server's items the mod saw. An item in
 * an item frame or item display, or a rare block placed in the world (its
 * type, no name, lore or enchantments), says where (`seen`); one in the
 * player's inventory, a chest or a trade window never does
 */
export const CollectablesReportSchema = v.object({
    items: v.pipe(
        v.array(v.object({ ...CollectableItemSchema.entries, seen: v.optional(PlaceSchema) })),
        v.minLength(1),
        v.maxLength(SYNC_LIMITS.MAX_COLLECTABLES_PER_REPORT),
    ),
});

export type CollectablesReport = v.InferOutput<typeof CollectablesReportSchema>;

/** A reported item, with where it was seen when it hangs */
export type ReportedCollectable = CollectablesReport['items'][number];

/** The version of `GET /collectables`' document */
export const COLLECTABLES_VERSION = 1;

/**
 * Answer of `GET /collectables`: the published collectables the mod saw,
 * each with the item frames, displays and placed blocks it was seen at (newest first)
 */
export const CollectablesIndexSchema = v.object({
    v: v.literal(COLLECTABLES_VERSION),
    items: v.array(v.object({
        ...CollectableItemSchema.entries,
        /** When it was first and last seen, ms since the epoch */
        first: Integer,
        last: Integer,
        places: v.optional(v.array(PlaceSchema), []),
    })),
});

export type CollectablesIndex = v.InferOutput<typeof CollectablesIndexSchema>;

/** A collectable of {@link CollectablesIndex} */
export type SeenCollectable = CollectablesIndex['items'][number];

/**
 * Read `GET /collectables`
 * @param data - The parsed JSON
 * @returns The index, or undefined when it isn't one
 */
export function parseCollectablesIndex(data: unknown): Readonly<CollectablesIndex> | undefined {
    const parsed = v.safeParse(CollectablesIndexSchema, data);
    return parsed.success ? parsed.output : undefined;
}
