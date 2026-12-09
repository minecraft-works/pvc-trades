/**
 * Shareable cart links (ADR-031): match the trades of a link with the trades
 * on the server now. A trade is found by its key; when the key is gone but the
 * same shop still sells the same result, the price (or amount) changed.
 *
 * @module cart/share-resolve
 */

import { getTradeKey } from '../trade-key.js';
import { joinTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import type { SharePayload } from './share-codec.js';

/** Trades available now: by key, and all of them (to find changed prices) */
export interface TradeLookup {
    readonly byKey: (key: string) => Trade | undefined;
    readonly all: () => readonly Trade[];
}

/** A shared trade as it is sold now */
export interface SharedTrade {
    /** The trade on the server now */
    readonly trade: Trade;
    readonly quantity: number;
}

/** A shared trade whose price or amount changed since the link was made */
export interface ChangedTrade extends SharedTrade {
    /** Key the link carried */
    readonly key: string;
}

/** What a link's trades turned into */
export interface ResolvedShare {
    /** Trades unchanged since the link was made, in link order */
    readonly found: readonly SharedTrade[];
    /** Trades whose price changed: the current trade is offered instead, in link order */
    readonly changed: readonly ChangedTrade[];
    /** Keys of trades no longer sold */
    readonly missing: readonly string[];
    /** Everything importable (found and changed) in link order */
    readonly items: readonly SharedTrade[];
}

/** Keys start with `x,y,z,world,`: the shop's place, which a price change does not move */
const PLACE_FIELDS = 4;

/**
 * The shop's place from a trade key
 * @param key - Trade key (`x,y,z,world,result,cost|amounts`)
 * @returns `x,y,z,world,` (with the trailing comma), or undefined for a key without a place
 */
function placeOf(key: string): string | undefined {
    let end = -1;
    for (let field = 0; field < PLACE_FIELDS; field++) {
        end = key.indexOf(',', end + 1);
        if (end === -1) { return undefined; }
    }
    return key.slice(0, end + 1);
}

/**
 * Index the trades by shop place, for finding what replaced a trade
 * @param trades - All trades
 * @returns Trades and their keys per place
 */
function indexByPlace(trades: readonly Trade[]): Map<string, { trade: Trade; key: string }[]> {
    const index = new Map<string, { trade: Trade; key: string }[]>();
    for (const trade of trades) {
        const key = getTradeKey(trade);
        const place = placeOf(key);
        if (place === undefined) { continue; }
        const entries = index.get(place) ?? [];
        entries.push({ trade, key });
        index.set(place, entries);
    }
    return index;
}

/**
 * The extras of a trade key (`#hash` of lore, enchantments, shulker contents), which a
 * price change leaves as it is
 * @param key - Trade key
 * @returns `#hash`, or '' for a trade without extras
 */
function extrasOf(key: string): string {
    const extras = key.indexOf('#', key.lastIndexOf('|'));
    return extras === -1 ? '' : key.slice(extras);
}

/**
 * Find the trade that replaced a vanished one: same shop, result and extras. If the
 * cost item is the same too, only the amounts changed. Only a clear match counts.
 * @param key - Key from the link
 * @param candidates - Trades of that shop not in the link or already taken
 * @returns The replacement, or undefined when there is none or it is ambiguous
 */
function findReplacement(key: string, candidates: readonly { trade: Trade; key: string }[]): Trade | undefined {
    const place = placeOf(key) ?? '';
    const extras = extrasOf(key);
    const sameResult = candidates.filter(entry => key.startsWith(`${place}${entry.trade.resultName},`) && extrasOf(entry.key) === extras);
    const sameCost = sameResult.filter(entry => key.startsWith(`${place}${entry.trade.resultName},${entry.trade.costName}|`));
    const [only, ...others] = sameCost.length > 0 ? sameCost : sameResult;
    return only !== undefined && others.length === 0 ? only.trade : undefined;
}

/**
 * Find the current trade for each vanished one
 * @param unmatched - Quantity by key for the keys that are not sold any more
 * @param taken - Keys of the link, which no vanished trade may be matched to
 * @param all - All trades sold now
 * @returns The replacements by vanished key, in link order
 */
function findChanged(unmatched: ReadonlyMap<string, number>, taken: Set<string>, all: readonly Trade[]): Map<string, SharedTrade> {
    const index = indexByPlace(all);
    const replaced = new Map<string, SharedTrade>();
    for (const [key, quantity] of unmatched) {
        const place = placeOf(key);
        const candidates = (place === undefined ? [] : index.get(place) ?? []).filter(entry => !taken.has(entry.key));
        const trade = findReplacement(key, candidates);
        if (trade) {
            taken.add(getTradeKey(trade));
            replaced.set(key, { trade, quantity });
        }
    }
    return replaced;
}

/**
 * Match the trades of a link with the trades sold now. The same trade twice in
 * a link counts once, with the quantities added.
 * @param payload - A decoded link
 * @param lookup - The trades sold now
 * @returns Found, changed and missing trades
 */
export function resolveShare(payload: SharePayload, lookup: TradeLookup): ResolvedShare {
    const quantities = new Map<string, number>();
    for (const [key, quantity] of payload.i) {
        quantities.set(key, (quantities.get(key) ?? 0) + quantity);
    }

    const direct = new Map<string, SharedTrade>();
    const unmatched = new Map<string, number>();
    for (const [key, quantity] of quantities) {
        const trade = lookup.byKey(key);
        if (trade) { direct.set(key, { trade, quantity }); } else { unmatched.set(key, quantity); }
    }
    const replaced = unmatched.size > 0 ? findChanged(unmatched, new Set(quantities.keys()), lookup.all()) : new Map<string, SharedTrade>();

    const slots = [...quantities.keys()].map(key => ({ key, slot: direct.get(key) ?? replaced.get(key) }));
    return {
        found: [...direct.values()],
        changed: [...replaced].map(([key, slot]) => ({ key, ...slot })),
        missing: slots.filter(({ slot }) => slot === undefined).map(({ key }) => key),
        items: slots.flatMap(({ slot }) => (slot ? [slot] : [])),
    };
}

/**
 * Add shared trades to a cart: quantities of trades already in the cart add up
 * @param cart - The cart now
 * @param shared - Trades to add
 * @returns The new cart: its trades in order, then the new ones
 */
export function mergeCarts(cart: readonly SharedTrade[], shared: readonly SharedTrade[]): SharedTrade[] {
    const merged = cart.map(item => ({ ...item }));
    const index = new Map(merged.map(item => [getTradeKey(item.trade), item]));
    for (const item of shared) {
        const key = getTradeKey(item.trade);
        const existing = index.get(key);
        if (existing) {
            existing.quantity += item.quantity;
        } else {
            const added = { ...item };
            merged.push(added);
            index.set(key, added);
        }
    }
    return merged;
}

/**
 * Text for a trade key whose trade is gone or changed
 * @param key - Trade key (`x,y,z,world,result,cost|amounts#hash`)
 * @returns "cost → result at x, y, z" (give → get), for showing as text
 */
export function describeKey(key: string): string {
    const place = placeOf(key);
    const rest = key.slice(place?.length ?? 0).split(/[#|]/, 1)[0] ?? '';
    const where = place === undefined ? '' : ` at ${place.split(',').slice(0, 3).join(', ')}`;
    const comma = rest.indexOf(',');
    const items = comma === -1 ? rest : joinTradeLine(rest.slice(comma + 1), rest.slice(0, comma));
    return `${items}${where}`;
}

/**
 * What a trade cost when the link was made
 * @param key - Trade key from the link
 * @returns The cost amounts and item, e.g. "5 + 2× Diamond Emerald", or '' when the key has none
 */
export function describeOldCost(key: string): string {
    const bar = key.lastIndexOf('|');
    if (bar === -1) { return ''; }
    const [, ...costAmounts] = (key.slice(bar + 1).split('#', 1)[0] ?? '').split(':');
    const place = placeOf(key);
    const names = key.slice(place?.length ?? 0, bar).split(',').slice(1).join(',');
    return costAmounts.length > 0 ? `${costAmounts.join(' + ')}× ${names}` : '';
}
