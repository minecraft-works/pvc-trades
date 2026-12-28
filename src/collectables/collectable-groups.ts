/**
 * The groups of the Collectables view (ADR-058): what a collectable is for,
 * not which Buying category it falls in. The server's items are named and
 * told by their lore ("GCU Events Collectible: 12", "Redeem at …", "BareBones
 * Coin …"), which the categories never read. Each collectable is in the
 * first group, in this order, that has it, else Other; the page lists the groups by name. Pure.
 *
 * @module collectables/collectable-groups
 */

import { isGearType, isPotionType, type PotionEffect, SERVER_ITEM_RULES } from '../contracts/server-items.js';
import { findLens, isItemInLens, isStackInLens, LENSES, type LensId } from '../search/lenses.js';
import type { Item } from '../types.js';

/** What the groups read of a collectable */
export interface GroupFacts {
    /** The stack that tells most about it */
    readonly item: Item;
    /** Its name without colour codes */
    readonly name: string;
    /** The lines of its lore without colour codes, of every variant */
    readonly lore: readonly string[];
    /** Custom potion effects, when it has any */
    readonly effects?: readonly PotionEffect[] | undefined;
}

/** A group of the page, in the order it is listed and decided */
interface GroupRule {
    readonly id: string;
    readonly label: string;
    readonly has: (facts: GroupFacts, text: string) => boolean;
}

/** The union that runs the server's events: its collectables are numbered, each from one event */
const GCU: Readonly<RegExp> = /\bgcu\b/u;

/** What a player gets for time spent on the server, awake or not */
const PLAYTIME: Readonly<RegExp> = /playtime|inactivity|\bafk\b/u;

/** What an owner hands out or redeems for something: vouchers, tickets, cards, cosmetics, tags, rewards */
const VOUCHER: Readonly<RegExp> = /voucher|ticket|gift card|certificate|cosmetic|\btag\b|greeting|redeem|\ban owner\b|terra2|adv pack|\btoken\b/u;

/** Money that no lens knows by name: a coin, a currency, the bank */
const MONEY: Readonly<RegExp> = /\bcoin\b|currency|\bbank\b/u;

/** Coins of the communities (a coin's lore may name it before the lens does) */
const COMMUNITY_COIN = 'barebones coin';

/** Armour, and what a player wears with it */
const WEARABLE: Readonly<RegExp> = /(?:_helmet|_chestplate|_leggings|_boots|_horse_armor)$|^(?:elytra|shield)$/u;

/**
 * Whether an item is in one of the Buying menu's categories
 * @param item - The stack
 * @param id - The category
 * @returns True when it is
 */
function inLens(item: Item, id: LensId): boolean {
    return LENSES.some(lens => lens.id === id && isStackInLens(item, lens));
}

const RARITIES_LENS = findLens('rarities');

/**
 * Whether an item's vanilla type is a rarity (or rare by nature, e.g. dragon egg),
 * ignoring that the stack itself is a collectable
 * @param type - The item's vanilla type
 * @returns True when it is
 */
function isRarityType(type: string): boolean {
    return (SERVER_ITEM_RULES.RARE_TYPES as readonly string[]).includes(type.toUpperCase())
        || (RARITIES_LENS !== undefined && isItemInLens(RARITIES_LENS, type));
}

/** The groups: the first that has a collectable wins, so this order decides; the page lists them by name */
export const COLLECTABLE_GROUPS: readonly GroupRule[] = [
    { id: 'gcu', label: 'GCU Union', has: (_facts, text) => GCU.test(text) },
    { id: 'potions', label: 'Vote Potions', has: ({ item, effects }) => isPotionType(item.type) && (effects?.length ?? 0) > 0 },
    { id: 'playtime', label: 'Playtime & AFK', has: (_facts, text) => PLAYTIME.test(text) },
    { id: 'vouchers', label: 'Vouchers & Rewards', has: (_facts, text) => VOUCHER.test(text) },
    { id: 'community', label: 'Community Coins', has: ({ item }, text) => inLens(item, 'community') || text.includes(COMMUNITY_COIN) },
    { id: 'currency', label: 'Server Currency', has: ({ item }, text) => inLens(item, 'currency') || MONEY.test(text) },
    { id: 'claims', label: 'Claim Blocks', has: ({ item }) => inLens(item, 'claims') },
    { id: 'wearables', label: 'Armor & Wings', has: ({ item }) => WEARABLE.test(item.type.toLowerCase()) },
    { id: 'tools', label: 'Weapons & Tools', has: ({ item }) => isGearType(item.type) },
    { id: 'eggs', label: 'Spawn Eggs', has: ({ item }) => item.type.toUpperCase().endsWith('_SPAWN_EGG') },
    { id: 'rarities', label: 'Rarities', has: ({ item }) => isRarityType(item.type) },
    // Renamed and glinting, with nothing to read: a joke, or a name to flaunt
    { id: 'curiosities', label: 'Curiosities', has: ({ lore }) => lore.length === 0 },
];

/** The group of the collectables that are in none, last */
export const OTHER_GROUP = { id: 'other', label: 'Other' } as const;

/**
 * The group a collectable is in
 * @param facts - What the groups read of it
 * @returns The id of the first group that has it, `other` for none
 *
 * @example
 * collectableGroupOf({ item: clock, name: 'GCU Events Collectible: 17', lore: ['Clock used as a timer'] }) // 'gcu'
 */
export function collectableGroupOf(facts: GroupFacts): string {
    const text = [facts.name, ...facts.lore].join('\n').toLowerCase();
    return COLLECTABLE_GROUPS.find(group => group.has(facts, text))?.id ?? OTHER_GROUP.id;
}
