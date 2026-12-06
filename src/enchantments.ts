/**
 * Enchantments of an item stack: which ones are real, the names the game
 * shows for them, short labels for the trade table and the text the search
 * matches. Runs in the shop data worker (`processTrade()`), so its tables stay
 * out of the page's initial bundle; trades carry the result.
 *
 * Only gear and enchanted books carry real enchantments. Custom items (coins,
 * certificates, protection blocks) get one just for the glint, e.g. Loyalty X
 * on a BB Coin; those are left out here and stay in the details dialog.
 *
 * @module enchantments
 */

import type { Item, TradeEnchantment } from './types.js';

/** A real enchantment on an item */
interface Enchantment {
    /** Identifier without `minecraft:`, e.g. `unbreaking` */
    readonly id: string;
    readonly level: number;
}

/** Tools, weapons and armour take enchantments, known by their type's suffix… */
const ENCHANTABLE_SUFFIX: Readonly<RegExp> = /_(?:SWORD|PICKAXE|AXE|SHOVEL|HOE|SPEAR|HELMET|CHESTPLATE|LEGGINGS|BOOTS|ON_A_STICK)$/;

/** …and so do these other gear types and enchanted books */
const ENCHANTABLE_TYPES: ReadonlySet<string> = new Set([
    'BOW', 'BRUSH', 'CROSSBOW', 'ELYTRA', 'ENCHANTED_BOOK', 'FISHING_ROD', 'FLINT_AND_STEEL', 'MACE', 'SHEARS', 'SHIELD', 'TRIDENT',
]);

/** Enchantments with a single level: the game shows no numeral for them */
const SINGLE_LEVEL: ReadonlySet<string> = new Set([
    'aqua_affinity', 'binding_curse', 'channeling', 'flame', 'infinity', 'mending', 'multishot', 'silk_touch', 'vanishing_curse',
]);

/** Short names for the trade table; others show in full */
const SHORT_NAMES: Readonly<Record<string, string>> = {
    aqua_affinity: 'Aqua',
    bane_of_arthropods: 'Bane',
    blast_protection: 'Blast Prot',
    depth_strider: 'Depth',
    efficiency: 'Eff',
    feather_falling: 'Feather',
    fire_aspect: 'Fire Asp',
    fire_protection: 'Fire Prot',
    knockback: 'Knock',
    luck_of_the_sea: 'Luck',
    projectile_protection: 'Proj Prot',
    protection: 'Prot',
    quick_charge: 'Quick',
    respiration: 'Resp',
    sharpness: 'Sharp',
    silk_touch: 'Silk',
    sweeping_edge: 'Sweep',
    unbreaking: 'Unb',
};

const ROMAN_NUMERALS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const;

/** Words written in lower case inside an enchantment name */
const MINOR_WORDS: ReadonlySet<string> = new Set(['of', 'the']);

const CURSE_SUFFIX = '_curse';

/**
 * The real enchantments of an item, sorted by identifier. Glint-only
 * enchantments on items that cannot be enchanted are left out.
 *
 * @param item - Item stack
 * @returns Its enchantments; empty when it has none
 */
function getEnchantments(item: Readonly<Item>): readonly Enchantment[] {
    const { enchant } = item;
    const type = item.type.replace('minecraft:', '').toUpperCase();
    if (!enchant || !(ENCHANTABLE_TYPES.has(type) || ENCHANTABLE_SUFFIX.test(type))) { return []; }
    // The feed is not validated this deep: skip anything that is not a positive whole level
    return Object.entries(enchant)
        .filter(([, level]) => Number.isSafeInteger(level) && level > 0)
        .map(([key, level]) => ({ id: key.replace('minecraft:', ''), level }))
        .toSorted((a, b) => a.id.localeCompare(b.id));
}

/**
 * The name the game shows for an enchantment
 *
 * @param id - Identifier without `minecraft:`
 * @returns Display name
 *
 * @example
 * getEnchantmentName('bane_of_arthropods') // 'Bane of Arthropods'
 * getEnchantmentName('vanishing_curse')    // 'Curse of Vanishing'
 */
export function getEnchantmentName(id: string): string {
    const words = id.endsWith(CURSE_SUFFIX) ? ['curse', 'of', id.slice(0, -CURSE_SUFFIX.length)] : id.split('_');
    return words
        .filter(Boolean)
        .map((word, index) => (index > 0 && MINOR_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
        .join(' ');
}

/**
 * One enchantment labelled for the table and the search. Like the game's
 * tooltip, a single-level enchantment at level I gets no numeral; levels go
 * up to X in Roman numerals, digits above.
 *
 * @param id - Identifier without `minecraft:`
 * @param level - Level
 * @returns Labels and search text
 */
function labelEnchantment(id: string, level: number): TradeEnchantment {
    const name = getEnchantmentName(id);
    const numeral = ROMAN_NUMERALS[level] ?? String(level);
    const suffix = level === 1 && SINGLE_LEVEL.has(id) ? '' : ` ${numeral}`;
    const lower = name.toLowerCase();
    return {
        id,
        label: `${name}${suffix}`,
        short: `${SHORT_NAMES[id] ?? name}${suffix}`,
        text: `${lower} ${level} ${lower} ${numeral.toLowerCase()}`,
    };
}

/**
 * The real enchantments of the given items, labelled: in full as the game
 * shows them, abbreviated for the trade table, and as lowercase search text
 * with the level in digits and Roman numerals, so "unbreaking 3" and
 * "unbreaking iii" both find it.
 *
 * @param items - Item stacks, e.g. the two cost items of a trade
 * @returns The enchantments, each item's sorted by identifier; empty when none is enchanted
 *
 * @example
 * describeEnchantments([{ type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:unbreaking': 3 } }])
 * // [{ id: 'unbreaking', label: 'Unbreaking III', short: 'Unb III', text: 'unbreaking 3 unbreaking iii' }]
 * describeEnchantments([{ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } }]) // []
 */
export function describeEnchantments(items: readonly (Readonly<Item> | undefined)[]): readonly TradeEnchantment[] {
    return items.flatMap(item => (item ? getEnchantments(item) : [])).map(({ id, level }) => labelEnchantment(id, level));
}
