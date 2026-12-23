/**
 * The shops of the current results, for the results map (ADR-043): one entry
 * per shop location (not per trade), in the order the results list them,
 * with the shop's matching trades and its best Deal %. Pure.
 *
 * @module map/result-shops
 */

import type { DeviationResult } from '../search/deviation.js';
import type { ShopLocation } from '../search/shop-filter.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import { getWorldId } from './worlds.js';

/** How a shop's best deal colours its marker: below market, above it, or not judged */
export type DealTone = 'good' | 'bad' | 'none' | 'place';

/** A shop on the results map; `place` for a place that is no shop (where an item was seen), drawn to stand out */
export interface ResultShop extends ShopLocation {
    /** The shop's trades among the results, in their order */
    readonly results: readonly FilterResult[];
    /** Its best Deal % among them, if any can be judged and bought */
    readonly best: DeviationResult | undefined;
    readonly tone: DealTone;
    /** Something placed in the world, drawn on the map as itself, not as a dot ({@link PlacedMark}) */
    readonly draw?: PlacedMark['draw'];
    /** Show it in its gallery, in front of the player: pressing it on the Map view does */
    readonly open?: PlacedMark['open'];
    /** A placed thing's {@link PlacedMark.key}: the same key, the same drawing */
    readonly key?: PlacedMark['key'];
    /** What it is, one and more than one, for the map's title (a gallery layer's item) */
    readonly noun?: readonly [string, string];
}

/** The shops of the results, capped */
export interface ResultShops {
    /** The first `maxShops` shops in the results' order */
    readonly shops: readonly ResultShop[];
    /** All shops in the results */
    readonly total: number;
    /** The shop at the focus location, if the results have one there (also past the cap) */
    readonly focused: ResultShop | undefined;
}

/** A shop's place in the world */
export type ShopPosition = Pick<ShopLocation, 'x' | 'y' | 'z' | 'world'>;

/**
 * An item of a gallery view's layer on the Map view (ADR-058 §2a): an item
 * in a shop or in an item frame or display, a picture in a shop or on a
 * wall, drawn on the map as itself
 */
export interface PlacedMark extends ShopPosition {
    /** The same while it shows the same thing at the same place: the map draws again when the marks' keys change */
    readonly key: string;
    /** What it is: its tooltip and its card's title */
    readonly title: string;
    /** Draw it into its marker, once the marker shows (a picture to fetch, textures to load) */
    readonly draw: (slot: HTMLElement) => void;
    /** Show it in its gallery, in front of the player (the item's tile, the picture large) */
    readonly open: () => void;
}

/**
 * A layer's mark as the results map shows it: a place, not a shop, drawn as itself
 * @param mark - The mark
 * @param noun - What its layer's items are, one and more than one
 * @returns It, as a spot of the map
 */
export function toPlacedShop(mark: PlacedMark, noun?: readonly [string, string]): ResultShop {
    const { x, y, z, world, key, title, draw, open } = mark;
    return { x, y, z, world, key, draw, open, ...(noun && { noun }), shopName: title, shopOwner: undefined, best: undefined, results: [], tone: 'place' };
}

/**
 * The key of a shop location
 * @param position - Shop position
 * @returns "x,y,z,world" with the world id
 */
function positionKey(position: ShopPosition): string {
    return `${String(position.x)},${String(position.y)},${String(position.z)},${getWorldId(position.world)}`;
}

/**
 * A shop of the results map from its group of results
 * @param group - The shop's first trade and its results
 * @param group.first - The shop's first trade
 * @param group.results - The shop's results, in their order
 * @param getDeviation - A trade's Deal %, if known
 * @returns The shop with its best deal
 */
function toResultShop(
    { first, results }: { readonly first: Trade; readonly results: readonly FilterResult[] },
    getDeviation: (trade: Trade) => DeviationResult | undefined,
): ResultShop {
    const best = findBestDeal(results, getDeviation);
    const { x, y, z, world, shopName, shopOwner } = first;
    return { x, y, z, world, shopName, shopOwner, best, results, tone: toneOf(best) };
}

/**
 * Group the results by shop location
 * @param results - Results in their shown order
 * @param getDeviation - A trade's Deal %, if known
 * @param maxShops - Most shops to keep (the first ones in the results' order)
 * @param focus - A shop to find among them, e.g. the one of a clicked row
 * @returns Shops with their trades and best deal, how many there were, and the focused shop
 *
 * @example
 * aggregateResultShops(results, getDeviation, 300).shops[0]?.tone // 'good'
 */
export function aggregateResultShops(
    results: readonly FilterResult[],
    getDeviation: (trade: Trade) => DeviationResult | undefined,
    maxShops: number,
    focus?: ShopPosition,
): ResultShops {
    const byLocation = new Map<string, { readonly first: Trade; readonly results: FilterResult[] }>();
    for (const result of results) {
        const key = positionKey(result.trade);
        const group = byLocation.get(key);
        if (group) { group.results.push(result); } else { byLocation.set(key, { first: result.trade, results: [result] }); }
    }
    const groups = [...byLocation.values()];
    const shops = groups.slice(0, maxShops).map(group => toResultShop(group, getDeviation));
    const focusIndex = focus ? groups.findIndex(({ first }) => positionKey(first) === positionKey(focus)) : -1;
    const focusGroup = groups[focusIndex];
    const focused = shops[focusIndex] ?? (focusGroup && toResultShop(focusGroup, getDeviation));
    return { shops, focused, total: byLocation.size };
}

/**
 * A shop that has none of the results, to show it on the results map anyway
 * @param shop - Its location, name and owner
 * @returns The shop without results or deal
 */
export function toShopWithoutResults(shop: ShopLocation): ResultShop {
    const { x, y, z, world, shopName, shopOwner } = shop;
    return { x, y, z, world, shopName, shopOwner, best: undefined, results: [], tone: 'none' };
}

/**
 * The marker colour of a best deal
 * @param best - The shop's best deviation, if any
 * @returns Good below market, bad above it, none when not judged
 */
function toneOf(best: DeviationResult | undefined): DealTone {
    if (best?.isGood === undefined) { return 'none'; }
    return best.isGood ? 'good' : 'bad';
}

/**
 * The lowest Deal % of a shop's trades. Full chests can't be bought and
 * estimates are no deals (ADR-038, ADR-019), so they don't count.
 * @param results - The shop's results
 * @param getDeviation - A trade's Deal %
 * @returns The best deviation, or undefined
 */
function findBestDeal(results: readonly FilterResult[], getDeviation: (trade: Trade) => DeviationResult | undefined): DeviationResult | undefined {
    let best: DeviationResult | undefined;
    for (const { trade } of results) {
        const deviation = trade.chestFull === true ? undefined : getDeviation(trade);
        if (deviation && deviation.basis !== 'estimate' && (!best || deviation.percent < best.percent)) { best = deviation; }
    }
    return best;
}

/**
 * The worlds the shops are in, the busiest first
 * @param shops - Result shops
 * @returns World ids with their shop count
 */
export function countShopsPerWorld(shops: readonly { readonly world: string }[]): readonly { readonly world: string; readonly count: number }[] {
    const counts = new Map<string, number>();
    for (const shop of shops) {
        const world = getWorldId(shop.world);
        counts.set(world, (counts.get(world) ?? 0) + 1);
    }
    return [...counts].map(([world, count]) => ({ world, count })).toSorted((a, b) => b.count - a.count);
}

/**
 * The world the results map opens on
 * @param worlds - Worlds with result shops, the busiest first
 * @param preferred - The world of the Nearby origin, if any
 * @returns The preferred world when it has shops, else the busiest, else the overworld
 */
export function pickStartWorld(worlds: readonly { readonly world: string }[], preferred: string | undefined): string {
    const wanted = preferred === undefined ? undefined : getWorldId(preferred);
    return worlds.find(entry => entry.world === wanted)?.world ?? worlds[0]?.world ?? 'overworld';
}
