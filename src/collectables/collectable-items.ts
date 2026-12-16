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

import { isGearType, overMaxLevels, type SeenCollectable, type ServerItemReason, serverItemReasons } from '../contracts/collectables.js';
import { withoutFormatCodes } from '../item-facts.js';
import { isTradable } from '../library.js';
import { findNamedItemLens } from '../named-items.js';
import type { Item, Trade } from '../types.js';

/** What a collectable is, to group them on the page */
export type CollectableKind = 'gear' | 'papers' | 'coins' | 'claims' | 'eggs' | 'other';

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
    readonly kind: CollectableKind;
    readonly reasons: readonly CollectableReason[];
    /** Enchantments above the game's highest level, as `[id, level]` */
    readonly overMax: readonly (readonly [string, number])[];
    /** Stacks of it that differ in lore or enchantments */
    readonly variants: number;
    /** Trades that sell it, tradable first */
    readonly sold: readonly Trade[];
    /** Trades that take it as payment, tradable first */
    readonly wanted: readonly Trade[];
    /** A player's game mod saw it (in an inventory, a chest, a trade window or hung) */
    readonly seenInGame: boolean;
    /** The item frames and displays it was seen in, newest first */
    readonly places: readonly CollectablePlace[];
    /** Lowercase text the page's search matches: name, lore, type */
    readonly searchText: string;
}

/** How the trades' items are read */
export interface CollectableOptions {
    /** The item as the game has it, before the app's mapping rules gave it a type of its own (see {@link restoreMapped}) */
    readonly restore?: (item: Item) => Item;
    /** The items players' game mods saw (`GET /collectables`) */
    readonly seen?: readonly SeenCollectable[];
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

/** Paper and books: what the server's tickets, certificates and vouchers are made of */
const PAPER_TYPES: ReadonlySet<string> = new Set(['PAPER', 'BOOK', 'ENCHANTED_BOOK', 'WRITABLE_BOOK', 'MAP', 'NAME_TAG']);

/** Names of tickets, certificates and vouchers, whatever item they are made of ("50 Votes Certificate" is a diamond) */
const PAPER_NAMES: Readonly<RegExp> = /certificate|ticket|voucher|note|contract|pass\b/i;

/**
 * What a collectable is
 * @param item - The stack
 * @returns Its kind
 */
function kindOf(item: Item): CollectableKind {
    const type = item.type.toUpperCase();
    const lens = findNamedItemLens(item.name, type.toLowerCase());
    if (lens === 'claims') { return 'claims'; }
    if (type.endsWith('_SPAWN_EGG')) { return 'eggs'; }
    if (isGearType(type)) { return 'gear'; }
    if (PAPER_TYPES.has(type) || PAPER_NAMES.test(withoutFormatCodes(item.name))) { return 'papers'; }
    return lens === 'currency' || lens === 'community' ? 'coins' : 'other';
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
 * Which collectable a stack is: its type and name (without a serial number); an unnamed one also by its enchantments
 * @param item - The stack
 * @returns Its key
 */
function collectableKey(item: Item): string {
    const name = baseName(item).toLowerCase();
    return `${item.type.toUpperCase()}|${name}|${name ? '' : enchantmentsKey(item)}`;
}

/**
 * A stack's name, lore and enchantments, to tell its variants apart (a numbered voucher is one each)
 * @param item - The stack
 * @returns Them as one string
 */
function variantKey(item: Item): string {
    return JSON.stringify([withoutFormatCodes(item.name).trim(), item.lore ?? [], enchantmentsKey(item)]);
}

/** A collectable while the trades are read */
interface Draft {
    readonly stacks: Map<string, { item: Item; count: number }>;
    readonly reasons: Set<CollectableReason>;
    readonly sold: Trade[];
    readonly wanted: Trade[];
    readonly sightings: SeenCollectable[];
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
 * How much a stack tells about the item: its lore first, then its enchantments
 * @param item - The stack
 * @returns A score, higher for more
 */
function detail(item: Item): number {
    return ((item.lore ?? []).length > 0 ? 2 : 0) + (Object.keys(item.enchant ?? {}).length > 0 ? 1 : 0);
}

/**
 * The finished collectable
 * @param key - Its key
 * @param draft - What the trades said
 * @returns It
 */
function finish(key: string, draft: Draft): Collectable {
    const stacks = [...draft.stacks.values()];
    // The stack that tells most (a shop may list it without its lore), then the one most shops trade
    let best = stacks[0];
    for (const stack of stacks) {
        if (best === undefined || (detail(stack.item) - detail(best.item) || stack.count - best.count) > 0) { best = stack; }
    }
    const item = best?.item ?? { type: 'AIR', name: '', amount: 0 };
    const name = displayName(item);
    const lore = stacks.flatMap(stack => (stack.item.lore ?? []).map(line => withoutFormatCodes(line)));
    return {
        key,
        item,
        name,
        kind: kindOf(item),
        reasons: [...draft.reasons],
        overMax: overMaxLevels(item),
        variants: stacks.length,
        sold: tradableFirst(draft.sold),
        wanted: tradableFirst(draft.wanted),
        seenInGame: draft.sightings.length > 0,
        places: placesOf(draft.sightings),
        searchText: [name, ...lore, item.type.replaceAll('_', ' ')].join(' ').toLowerCase(),
    };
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
 * The collectables the trades sell or take as payment, and those the game mods saw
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
    const draftOf = (item: Item, count: number): Draft | undefined => {
        const reasons = serverItemReasons(item);
        if (reasons.length === 0) { return undefined; }
        const key = collectableKey(item);
        const draft: Draft = drafts.get(key) ?? { stacks: new Map(), reasons: new Set(), sold: [], wanted: [], sightings: [] };
        drafts.set(key, draft);
        for (const reason of reasons) { draft.reasons.add(reason); }
        const variant = variantKey(item);
        const stack = draft.stacks.get(variant) ?? { item, count: 0 };
        stack.count += count;
        draft.stacks.set(variant, stack);
        return draft;
    };
    const add = (mapped: Item | undefined, trade: Trade, side: 'sold' | 'wanted'): void => {
        const draft = mapped ? draftOf(restore(mapped), 1) : undefined;
        if (draft && !draft[side].includes(trade)) { draft[side].push(trade); }
    };
    for (const trade of trades) {
        add(trade.resultItem, trade, 'sold');
        add(trade.item1, trade, 'wanted');
        add(trade.item2, trade, 'wanted');
    }
    for (const seen of options.seen ?? []) { draftOf(seenItem(seen), 0)?.sightings.push(seen); }
    return [...drafts].map(([key, draft]) => finish(key, draft)).toSorted((a, b) =>
        (b.sold.length + b.wanted.length) - (a.sold.length + a.wanted.length) || a.name.localeCompare(b.name));
}