/**
 * Collectables (ADR-057): the server's own items in the shop data, the
 * ones the game itself never makes. A vanilla client can only rename an
 * item, so an item is the server's (or a plugin's) when it has something a
 * player can't give it: lore, a glint on an item that can't be enchanted, an
 * enchantment above the game's highest level (Infinity 69 on a ticket). One
 * collectable per type and name, with the shops that sell it and those that
 * take it as payment, and the item frames and displays players' game mods saw
 * it in (GET /collectables, ADR-057 section 6): an item no shop trades is
 * one too. Shulker boxes, bundles and maps (their own page) are left out. Pure.
 *
 * @module collectables/collectable-items
 */

import type { SeenCollectable } from '../contracts/collectables.js';
import { overMaxLevels, type PotionEffect, type ServerItemReason, serverItemReasons } from '../contracts/server-items.js';
import { withoutFormatCodes } from '../item-facts.js';
import { isTradable } from '../library.js';
import { exactName } from '../search/query.js';
import type { SearchSide } from '../search/scope.js';
import { exactResultName } from '../search/trade-filter.js';
import type { Item, Trade } from '../types.js';
import { getItemName, getItemStackNames } from '../valuation/item-names.js';
import { collectableGroupOf } from './collectable-groups.js';
import { formatPotionEffect } from './potion-effects.js';

/** An item frame or item display a collectable was seen in */
export type CollectablePlace = SeenCollectable['places'][number];

/** Why an item counts as a collectable */
export type CollectableReason = ServerItemReason;

/** One of the server's own items, with who sells it and who takes it */
export interface Collectable {
    readonly key: string;
    /** The stack that tells most about it (lore, then enchantments), then the one most shops trade, to draw it */
    readonly item: Item;
    /** Its name without colour codes, or the item type's for an unnamed one */
    readonly name: string;
    /** The id of the page's group it is in (collectable-groups.ts) */
    readonly group: string;
    readonly reasons: readonly CollectableReason[];
    /** Enchantments above the game's highest level, as `[id, level]` */
    readonly overMax: readonly (readonly [string, number])[];
    /** Custom potion effects (vote potions and other server potions) */
    readonly effects: readonly PotionEffect[];
    /** Explicit potion liquid RGB colour (0x000000–0xFFFFFF), when reported by the game mod */
    readonly color?: number | undefined;
    /** Stacks of it that differ in lore or enchantments */
    readonly variants: number;
    /** Trades that sell it, tradable first */
    readonly sold: readonly Trade[];
    /** Trades that take it as payment, tradable first */
    readonly wanted: readonly Trade[];
    /** A player's game mod saw it (in an inventory, a chest, a trade window or hung) */
    readonly seenInGame: boolean;
    /** When a game mod first saw it (ms since the epoch), or 0 when none has */
    readonly first: number;
    /** The item frames and displays it was seen in, newest first */
    readonly places: readonly CollectablePlace[];
    /** Lowercase text the page's search matches: name, lore, type */
    readonly searchText: string;
    /**
     * The search that finds its trades: the name the trades know it by (the
     * mapping rules may give it another: a 50 Votes Certificate trades as a
     * Vote diamond), on the side shops sell it, else take it, with how many
     * trades it lists (the search leaves out those without stock); undefined
     * when no trade with stock has it
     */
    readonly tradeSearch: { readonly side: SearchSide; readonly name: string; readonly count: number } | undefined;
}

/** How the trades' items are read */
export interface CollectableOptions {
    /** The item as the game has it, before the app's mapping rules gave it a type of its own (see {@link restoreMapped}) */
    readonly restore?: (item: Item) => Item;
    /** The items players' game mods saw (`GET /collectables`) */
    readonly seen?: readonly SeenCollectable[];
    /** Item types listed even when no trade has one and nobody saw one: those rare by nature (`SERVER_ITEM_RULES.RARE_TYPES`) */
    readonly known?: readonly string[];
}

/** A mapping rule of public/trade_conversions.json, as far as it says what the item was */
export interface MappedItemRule {
    readonly item: string;
    readonly originalName?: string | undefined;
    readonly customName: string;
}

/**
 * Undo the app's mapping rules (library.ts `applyMapping()`): they give a
 * server item a type of its own and no name ("PLAYTIME_CERTIFICATE"), but
 * the game draws it as the item it is (a book named "Playtime Certificate")
 * @param rules - The mapping rules
 * @returns A function giving each item its game type and name back; other items stay as they are
 *
 * @example
 * restoreMapped(rules)({ type: 'PLAYTIME_CERTIFICATE', name: '', amount: 1 }) // { type: 'BOOK', name: 'Playtime Certificate', amount: 1 }
 */
export function restoreMapped(rules: readonly MappedItemRule[]): (item: Item) => Item {
    const byType = new Map<string, MappedItemRule>();
    for (const rule of rules) { if (!byType.has(rule.customName)) { byType.set(rule.customName, rule); } }
    return (item) => {
        const rule = item.name === '' ? byType.get(item.type) : undefined;
        return rule ? { ...item, type: rule.item, name: rule.originalName ?? '' } : item;
    };
}

/** A serial number the server puts after a voucher's name ("Skip the Queue Ticket ID104"): one collectable whatever the number */
const SERIAL: Readonly<RegExp> = /\sID#?\d+$/i;

/**
 * A stack's name without colour codes and serial number
 * @param item - The stack
 * @returns It, trimmed
 */
function baseName(item: Item): string {
    return withoutFormatCodes(item.name).trim().replace(SERIAL, '');
}

/**
 * An enchantment's id without its namespace
 * @param key - `minecraft:infinity` or `infinity`
 * @returns `infinity`
 */
function enchantmentId(key: string): string {
    return key.replace(/^minecraft:/, '');
}

/**
 * A stack's name as the page shows it
 * @param item - The stack
 * @returns Its name without colour codes, or its type in words (`Nether star`)
 */
function displayName(item: Item): string {
    const name = baseName(item);
    if (name) { return name; }
    const words = item.type.toLowerCase().replaceAll('_', ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * An item's enchantments in one order, without their namespace
 * @param item - The stack
 * @returns e.g. "fire_aspect=3,knockback=3"
 */
function enchantmentsKey(item: Item): string {
    return Object.entries(item.enchant ?? {})
        .map(([key, level]) => `${enchantmentId(key)}=${String(level)}`)
        .toSorted((a, b) => a.localeCompare(b))
        .join(',');
}

/**
 * A potion's custom effects in one order, without their namespace
 * @param effects - The effects
 * @returns e.g. "haste=0/60,instant_damage=2/220"
 */
function effectsKey(effects: readonly PotionEffect[]): string {
    return effects
        .map(effect => `${enchantmentId(effect.id)}=${String(effect.amplifier)}/${String(effect.duration)}`)
        .toSorted((a, b) => a.localeCompare(b))
        .join(',');
}

/**
 * Which collectable a stack is: its type and name (without a serial number); an unnamed one also by its enchantments or effects
 * @param item - The stack
 * @param effects - Its custom potion effects
 * @returns Its key
 */
function collectableKey(item: Item, effects: readonly PotionEffect[]): string {
    const name = baseName(item).toLowerCase();
    const extra = effects.length > 0 ? effectsKey(effects) : enchantmentsKey(item);
    return `${item.type.toUpperCase()}|${name}|${name ? '' : extra}`;
}

/**
 * A stack's name, lore, enchantments and custom effects, to tell its variants apart (a numbered voucher is one each)
 * @param item - The stack
 * @param effects - Its custom potion effects
 * @returns Them as one string
 */
function variantKey(item: Item, effects: readonly PotionEffect[]): string {
    return JSON.stringify([withoutFormatCodes(item.name).trim(), item.lore ?? [], enchantmentsKey(item), effectsKey(effects)]);
}

/** A collectable while the trades are read */
interface Draft {
    readonly stacks: Map<string, { item: Item; effects: readonly PotionEffect[]; color?: number | undefined; count: number }>;
    readonly reasons: Set<CollectableReason>;
    readonly sold: Trade[];
    readonly wanted: Trade[];
    readonly sightings: SeenCollectable[];
    /** The name the trades know it by, on each side */
    readonly names: { sold?: string; wanted?: string };
}

/**
 * Tradable trades first, keeping their order otherwise
 * @param trades - Trades
 * @returns Them, sorted
 */
function tradableFirst(trades: readonly Trade[]): readonly Trade[] {
    return trades.toSorted((a, b) => Number(isTradable(b)) - Number(isTradable(a)));
}

/**
 * How much a stack tells about the item: its lore and custom effects first, then its enchantments
 * @param item - The stack
 * @param effects - Its custom potion effects
 * @returns A score, higher for more
 */
function detail(item: Item, effects: readonly PotionEffect[]): number {
    return ((item.lore ?? []).length > 0 ? 2 : 0) + (effects.length > 0 ? 2 : 0) + (Object.keys(item.enchant ?? {}).length > 0 ? 1 : 0);
}

/** How many trades with stock an exact search finds by each name (as `exactName` has it), on each side */
interface ListedNames {
    readonly sold: ReadonlyMap<string, number>;
    readonly wanted: ReadonlyMap<string, number>;
}

/**
 * Count the trades an exact search lists by each name: Buying matches the
 * result's text or label, Paying the names of what a trade takes; trades
 * without stock are never listed
 * @param trades - The trades
 * @returns The counts
 */
function countListed(trades: readonly Trade[]): ListedNames {
    const sold = new Map<string, number>();
    const wanted = new Map<string, number>();
    const add = (counts: Map<string, number>, names: readonly string[]): void => {
        for (const name of new Set(names.map(each => exactName(each)))) { counts.set(name, (counts.get(name) ?? 0) + 1); }
    };
    for (const trade of trades) {
        if (trade.stock === 0) { continue; }
        add(sold, [trade.resultText, ...(trade.resultLabel === undefined ? [] : [trade.resultLabel])]);
        add(wanted, [trade.item1, trade.item2].flatMap(item => (item ? getItemStackNames(item) : [])));
    }
    return { sold, wanted };
}

/**
 * The search that finds a collectable's trades: by the name they sell it under, else the one they take it under,
 * counting the trades it lists: those with stock, of every item the trades call by that name
 * @param draft - What the trades said
 * @param listed - What an exact search lists by each name
 * @returns The search, or undefined when no trade with stock has it
 */
function tradeSearchOf(draft: Readonly<Draft>, listed: ListedNames): Collectable['tradeSearch'] {
    const sold = draft.sold.filter(trade => trade.stock > 0).length;
    if (sold > 0 && draft.names.sold !== undefined) {
        return { side: 'buy', name: draft.names.sold, count: listed.sold.get(exactName(draft.names.sold)) ?? sold };
    }
    const wanted = draft.wanted.filter(trade => trade.stock > 0).length;
    if (wanted === 0 || draft.names.wanted === undefined) { return undefined; }
    return { side: 'pay', name: draft.names.wanted, count: listed.wanted.get(exactName(draft.names.wanted)) ?? wanted };
}

/**
 * The finished collectable
 * @param key - Its key
 * @param draft - What the trades said
 * @param listed - What an exact search lists by each name
 * @returns It
 */
function finish(key: string, draft: Draft, listed: ListedNames): Collectable {
    const stacks = [...draft.stacks.values()];
    // The stack that tells most (a shop may list it without its lore), then the one most shops trade
    let best = stacks[0];
    for (const stack of stacks) {
        if (best === undefined || (detail(stack.item, stack.effects) - detail(best.item, best.effects) || stack.count - best.count) > 0) { best = stack; }
    }
    const item = best?.item ?? { type: 'AIR', name: '', amount: 0 };
    const effects = best?.effects ?? [];
    const color = best?.color;
    const name = displayName(item);
    const lore = stacks.flatMap(stack => (stack.item.lore ?? []).map(line => withoutFormatCodes(line)));
    const effectText = effects.map(effect => formatPotionEffect(effect));
    return {
        key,
        item,
        name,
        effects,
        color,
        group: collectableGroupOf({ item, name, lore, effects }),
        reasons: [...draft.reasons],
        overMax: overMaxLevels(item),
        variants: stacks.length,
        sold: tradableFirst(draft.sold),
        wanted: tradableFirst(draft.wanted),
        seenInGame: draft.sightings.length > 0,
        first: firstSeen(draft.sightings),
        places: placesOf(draft.sightings),
        searchText: [name, ...lore, ...effectText, item.type.replaceAll('_', ' ')].join(' ').toLowerCase(),
        tradeSearch: tradeSearchOf(draft, listed),
    };
}

/**
 * When a collectable was first seen by a game mod: the earliest of its sightings
 * @param sightings - What the game mods saw of it
 * @returns Milliseconds since the epoch, or 0 when no mod has reported it
 */
function firstSeen(sightings: readonly SeenCollectable[]): number {
    let earliest = Number.POSITIVE_INFINITY;
    for (const sighting of sightings) {
        if (sighting.first < earliest) { earliest = sighting.first; }
    }
    return Number.isFinite(earliest) ? earliest : 0;
}

/**
 * The places of an item's sightings, newest first, each place once
 * @param sightings - What the game mods saw of it
 * @returns The places
 */
function placesOf(sightings: readonly SeenCollectable[]): readonly CollectablePlace[] {
    const places = new Map<string, CollectablePlace>();
    for (const sighting of sightings.toSorted((a, b) => b.last - a.last)) {
        for (const place of sighting.places) {
            const id = `${place.world}|${String(place.x)}|${String(place.y)}|${String(place.z)}`;
            if (!places.has(id)) { places.set(id, place); }
        }
    }
    return [...places.values()];
}

/**
 * A stack as the trades carry it
 * @param seen - An item a game mod saw
 * @returns It as an item of one
 */
function seenItem(seen: Readonly<SeenCollectable>): Item {
    return { type: seen.type, name: seen.name, amount: 1, lore: seen.lore, enchant: seen.enchant };
}

/**
 * The collectables the trades sell or take as payment, those the game mods
 * saw, and the known types even when neither has one
 * @param trades - The trades (without hidden shops)
 * @param options - What else decides whether an item is one, and what the mods saw
 * @returns One per collectable, the most traded first, then by name
 *
 * @example
 * findCollectables(trades).map(c => c.name) // ['Playtime Certificate', 'BB Coin', 'Nerchius Poop', …]
 */
export function findCollectables(trades: readonly Trade[], options: CollectableOptions = {}): readonly Collectable[] {
    const drafts = new Map<string, Draft>();
    const restore = options.restore ?? ((item: Item): Item => item);
    const draftOf = (item: Item, count: number, effects: readonly PotionEffect[] = [], color?: number): Draft | undefined => {
        const reasons = serverItemReasons({ ...item, effects });
        if (reasons.length === 0) { return undefined; }
        const key = collectableKey(item, effects);
        const draft: Draft = drafts.get(key) ?? { stacks: new Map(), reasons: new Set(), sold: [], wanted: [], sightings: [], names: {} };
        drafts.set(key, draft);
        for (const reason of reasons) { draft.reasons.add(reason); }
        const variant = variantKey(item, effects);
        const stack = draft.stacks.get(variant) ?? { item, effects, color, count: 0 };
        stack.color ??= color;
        stack.count += count;
        draft.stacks.set(variant, stack);
        return draft;
    };
    const add = (mapped: Item | undefined, trade: Trade, side: 'sold' | 'wanted'): void => {
        const draft = mapped ? draftOf(restore(mapped), 1) : undefined;
        if (!mapped || !draft) { return; }
        if (!draft[side].includes(trade)) { draft[side].push(trade); }
        // As an exact search finds it: the seller's name on the Buying side, the item's name on the Paying side
        draft.names[side] ??= side === 'sold' ? exactResultName(trade) : getItemName(mapped);
    };
    for (const trade of trades) {
        add(trade.resultItem, trade, 'sold');
        add(trade.item1, trade, 'wanted');
        add(trade.item2, trade, 'wanted');
    }
    for (const seen of options.seen ?? []) { draftOf(seenItem(seen), 0, seen.effects, seen.color)?.sightings.push(seen); }
    // Known before anyone trades or sees one (a dragon egg): listed as they are
    const types = new Set([...drafts.values()].flatMap(draft => [...draft.stacks.values()].map(stack => stack.item.type)));
    for (const type of options.known ?? []) {
        if (!types.has(type)) { draftOf({ type, name: '', amount: 1 }, 0); }
    }
    const listed = countListed(trades);
    return [...drafts].map(([key, draft]) => finish(key, draft, listed)).toSorted((a, b) =>
        (b.sold.length + b.wanted.length) - (a.sold.length + a.wanted.length) || a.name.localeCompare(b.name));
}