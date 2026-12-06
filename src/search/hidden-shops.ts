/**
 * Pure helpers for the shops and owners a player hid from their results:
 * reading them back and matching trades against them (what hiding records
 * and the names are in hide-shop.ts, which only lazy code needs). Hiding is a
 * personal view: it never changes the prices or the Deal % (see ADR-041).
 *
 * @module search/hidden-shops
 */

import * as v from 'valibot';

import type { Trade } from '../types.js';

/** A hidden owner (all their shops) or one hidden shop, known by its place */
export type HiddenShop =
    | { readonly kind: 'owner'; readonly owner: string }
    | {
        readonly kind: 'shop';
        readonly owner: string;
        /** Shop name, or "Shop at x, y, z" for a shop without one */
        readonly name: string;
        /** `x,y,z,world` of the shop */
        readonly place: string;
    };

/** A stored entry: a shop has a place, an owner only a name */
const StoredHiddenShopSchema = v.object({
    owner: v.string(),
    name: v.optional(v.string()),
    place: v.optional(v.string()),
});

/** Where a trade's shop is */
export type Place = Pick<Trade, 'x' | 'y' | 'z' | 'world'>;

/**
 * Where a shop is, as hidden shops are known
 * @param trade - Trade in the shop
 * @returns `x,y,z,world`
 */
export function placeOf(trade: Readonly<Place>): string {
    return `${trade.x},${trade.y},${trade.z},${trade.world}`;
}

/**
 * Read a stored entry
 * @param data - One entry from localStorage
 * @returns The hidden shop or owner, or undefined when the entry is not valid
 */
export function parseHiddenShop(data: unknown): HiddenShop | undefined {
    const parsed = v.safeParse(StoredHiddenShopSchema, data);
    if (!parsed.success) { return undefined; }
    const { owner, name, place } = parsed.output;
    if (place) { return { kind: 'shop', name: name ?? place, owner, place }; }
    return owner ? { kind: 'owner', owner } : undefined;
}

/**
 * Identity of a hidden entry: hiding the same shop or owner twice is one entry
 * @param entry - Hidden owner or shop
 * @returns Key
 */
export function hiddenShopKey(entry: HiddenShop): string {
    return entry.kind === 'owner' ? `owner:${entry.owner.toLowerCase()}` : `shop:${entry.place}`;
}

/**
 * Prepare a check whether a trade is in a hidden shop or of a hidden owner
 * @param entries - Hidden owners and shops
 * @returns True for a trade to leave out of the results
 *
 * @example
 * const isHidden = createHiddenShopMatcher([{ kind: 'owner', owner: 'Ann' }]);
 * isHidden(tradeOfAnn) // true
 */
export function createHiddenShopMatcher(entries: readonly HiddenShop[]): (trade: Readonly<Place & Pick<Trade, 'shopOwner'>>) => boolean {
    if (entries.length === 0) { return () => false; }
    const owners = new Set(entries.flatMap(entry => (entry.kind === 'owner' ? [entry.owner.toLowerCase()] : [])));
    const places = new Set(entries.flatMap(entry => (entry.kind === 'shop' ? [entry.place] : [])));
    return trade => (trade.shopOwner !== undefined && owners.has(trade.shopOwner.toLowerCase())) || places.has(placeOf(trade));
}
