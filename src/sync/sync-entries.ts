/**
 * The synced collections as entries (ADR-045): what each store holds now, as
 * `key → value` maps in the protocol's format, and those entries back as
 * store contents. Pure, so the merge rules are tested without a page.
 *
 * @module sync/sync-entries
 */

import * as v from 'valibot';

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import type { CartItem } from '../cart/cart-item.js';
import {
    type BookmarkValue,
    BookmarkValueSchema,
    type CartValue,
    CartValueSchema,
    type HiddenValue,
    parseValue,
    type SyncCollection,
    type TradeSnapshot,
    type WatchlistValue,
    WatchlistValueSchema,
} from '../contracts/sync-values.js';
import type { FavoriteItem } from '../favorites/favorite-item.js';
import { getWorldId } from '../map/worlds.js';
import { type HiddenShop, hiddenShopKey, parseHiddenShop } from '../search/hidden-shops.js';
import { getCostParts } from '../trade-cost.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';

/** A collection's entries: key → value */
export type EntryMap = ReadonlyMap<string, unknown>;

/**
 * JSON with the keys of every object sorted, so equal values give equal text
 * @param value - Value
 * @returns Canonical JSON
 */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, nested: unknown) => {
        if (typeof nested !== 'object' || nested === null || Array.isArray(nested)) { return nested; }
        return Object.fromEntries(Object.entries(nested).toSorted(([a], [b]) => a.localeCompare(b)));
    });
}

/**
 * Whether two collections hold the same entries
 * @param a - Entries
 * @param b - Entries
 * @returns True when both have the same keys with equal values
 */
export function sameEntries(a: EntryMap, b: EntryMap): boolean {
    if (a.size !== b.size) { return false; }
    for (const [key, value] of a) {
        if (!b.has(key) || canonicalJson(value) !== canonicalJson(b.get(key))) { return false; }
    }
    return true;
}

/**
 * What a device without shop data (the game mod) needs to know of a trade
 * @param trade - Trade
 * @returns Place, result, costs, shop and owner
 */
export function tradeSnapshot(trade: Readonly<Trade>): TradeSnapshot {
    return {
        x: trade.x,
        y: trade.y,
        z: trade.z,
        // The protocol's world (`overworld`), not the feed's (`World`): the mod compares it with where the player is
        world: getWorldId(trade.world),
        result: trade.resultName,
        resultAmount: trade.resultAmount,
        costs: getCostParts(trade).map(({ name, amount }) => ({ name, amount })),
        ...(trade.shopName !== undefined && trade.shopName !== '' && { shop: trade.shopName }),
        ...(trade.shopOwner !== undefined && trade.shopOwner !== '' && { owner: trade.shopOwner }),
    };
}

/**
 * Keep only entries the protocol accepts (a device must not send what the server refuses)
 * @param collection - Collection
 * @param entries - Entries
 * @returns The valid ones, with their values as validated
 */
function validEntries(collection: SyncCollection, entries: ReadonlyMap<string, unknown>): Map<string, unknown> {
    const valid = new Map<string, unknown>();
    for (const [key, value] of entries) {
        const parsed = parseValue(collection, key, value);
        if (parsed !== undefined) { valid.set(key, parsed); }
    }
    return valid;
}

/**
 * The cart as entries: trade key → quantity and snapshot
 * @param items - Cart items
 * @returns Entries; a trade twice in the cart counts once (as in the cart store)
 */
export function cartEntries(items: readonly CartItem[]): Map<string, unknown> {
    const entries = new Map<string, CartValue>();
    for (const { trade, quantity } of items) {
        const key = getTradeKey(trade);
        if (!entries.has(key)) { entries.set(key, { q: quantity, t: tradeSnapshot(trade) }); }
    }
    return validEntries('cart', entries);
}

/**
 * The quantity of a synced cart entry
 * @param value - Cart entry value
 * @returns Quantity, or undefined when the value is not a cart entry
 */
export function cartQuantity(value: unknown): number | undefined {
    const parsed = v.safeParse(CartValueSchema, value);
    return parsed.success ? parsed.output.q : undefined;
}

/**
 * The collected stops as entries: trade key → true
 * @param completedKeys - Trade keys of the collected stops
 * @returns Entries
 */
export function progressEntries(completedKeys: Iterable<string>): Map<string, unknown> {
    return validEntries('progress', new Map([...completedKeys].map(key => [key, true])));
}

/**
 * The watchlist as entries: lowercase item name → when added and whether it alerts
 * @param items - Watched items
 * @returns Entries
 */
export function watchlistEntries(items: readonly FavoriteItem[]): Map<string, unknown> {
    return validEntries('watchlist', new Map(items.map((item): [string, WatchlistValue] => [
        item.itemName,
        { addedAt: item.addedAt, ...(item.alert !== undefined && { alert: item.alert }) },
    ])));
}

/**
 * Entries as the watchlist
 * @param entries - Watchlist entries
 * @returns Watched items; invalid entries are left out
 */
export function watchlistItems(entries: EntryMap): FavoriteItem[] {
    return [...entries].flatMap(([itemName, value]) => {
        const parsed = v.safeParse(WatchlistValueSchema, value);
        if (!parsed.success) { return []; }
        const { addedAt, alert } = parsed.output;
        return [{ itemName, addedAt, ...(alert !== undefined && { alert }) }];
    });
}

/**
 * The hidden shops and owners as entries
 * @param hidden - Hidden owners and shops
 * @returns Entries: `owner:<name>` → `{ owner }`, `shop:<place>` → `{ owner, name, place }`
 */
export function hiddenEntries(hidden: readonly HiddenShop[]): Map<string, unknown> {
    return validEntries('hidden', new Map(hidden.map((entry): [string, HiddenValue] => [
        hiddenShopKey(entry),
        entry.kind === 'owner' ? { owner: entry.owner } : { owner: entry.owner, name: entry.name, place: entry.place },
    ])));
}

/**
 * Entries as hidden owners and shops
 * @param entries - Hidden entries
 * @returns Owners and shops; invalid entries are left out
 */
export function hiddenItems(entries: EntryMap): HiddenShop[] {
    return [...validEntries('hidden', entries).values()].flatMap(value => parseHiddenShop(value) ?? []);
}

/** The synced preferences */
export interface SyncedPrefs {
    /** Player name for live navigation and Nearby; '' for none */
    readonly player: string;
    readonly flipAlerts: boolean;
}

/**
 * The preferences as entries; a preference at its default has no entry
 * @param prefs - Preferences
 * @returns Entries `player` and `flipAlerts`
 */
export function prefsEntries(prefs: SyncedPrefs): Map<string, unknown> {
    const entries = new Map<string, unknown>();
    const player = prefs.player.trim();
    if (player !== '') { entries.set('player', player); }
    if (prefs.flipAlerts) { entries.set('flipAlerts', true); }
    return validEntries('prefs', entries);
}

/**
 * Entries as preferences
 * @param entries - Preference entries
 * @returns Preferences; a missing or invalid entry is the default
 */
export function prefsOf(entries: EntryMap): SyncedPrefs {
    const valid = validEntries('prefs', entries);
    const player = valid.get('player');
    return { player: typeof player === 'string' ? player : '', flipAlerts: valid.get('flipAlerts') === true };
}

/**
 * Personal bookmarks as entries: bookmark id → position, world, label, colour, addedAt, disabled
 * @param items - Bookmarks
 * @returns Validated entries
 */
export function bookmarkEntries(items: readonly BookmarkItem[]): Map<string, unknown> {
    return validEntries('bookmarks', new Map(items.map((item): [string, BookmarkValue] => [
        item.id,
        {
            x: item.x,
            y: item.y,
            z: item.z,
            world: item.world,
            color: item.color,
            addedAt: item.addedAt,
            ...(item.label !== undefined && item.label.length > 0 && { label: item.label }),
            ...(item.disabled === true && { disabled: true }),
            ...(item.linked !== undefined && { linked: item.linked }),
        },
    ])));
}

/**
 * Entries as personal bookmarks
 * @param entries - Bookmark entries
 * @returns Bookmarks; invalid entries are left out
 */
export function bookmarkItems(entries: EntryMap): BookmarkItem[] {
    return [...entries].flatMap(([id, value]) => {
        const parsed = v.safeParse(BookmarkValueSchema, value);
        if (!parsed.success) { return []; }
        const { x, y, z, world, label, color, addedAt, disabled, linked } = parsed.output;
        return [{
            id, x, y, z, world, color, addedAt,
            ...(label !== undefined && label.length > 0 && { label }),
            ...(disabled === true && { disabled: true }),
            ...(linked !== undefined && { linked }),
        }];
    });
}
