/**
 * The shops of the current results, for the results map (ADR-043): one entry
 * per shop location (not per trade), in the order the results list them,
 * with the shop's matching trades and its best Deal % (which of overlapping
 * dots shows). A dot is a player's shop or an admin shop, never coloured
 * by its deals. Pure.
 *
 * @module map/result-shops
 */

import type { DeviationResult } from '../search/deviation.js';
import { isAdminShop, type ShopLocation } from '../search/shop-filter.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import { getWorldId } from './worlds.js';

/** What a dot is: a player's shop, an admin shop (black), or a place that is no shop */
export type DotKind = 'player' | 'admin' | 'place';

/** A shop on the results map; `place` for a place that is no shop (where an item was seen), drawn to stand out */
export interface ResultShop extends ShopLocation {
    /** The shop's trades among the results, in their order */
    readonly results: readonly FilterResult[];
    /** Its best Deal % among them, if any can be judged and bought: it leads overlapping dots */
    readonly best: DeviationResult | undefined;
    readonly kind: DotKind;
    /** Something placed in the world, drawn on the map as itself, not as a dot ({@link PlacedMark}) */
    readonly draw?: PlacedMark['draw'];
    /** Show it in its gallery, in front of the player: pressing it on the Map view does */
    readonly open?: PlacedMark['open'];
    /** A placed thing's {@link PlacedMark.key}: the same key, the same drawing */
    readonly key?: PlacedMark['key'];
    /** What it is, one and more than one, for the map's title (a gallery layer's item) */
    readonly noun?: readonly [string, string];
    /** Clicked trade row's key, so history keeps the trade item shown on selection */
    readonly tradeKey?: string | undefined;
    /** Draws the clicked trade's item on the selected marker instead of the blue pin */
    readonly selectedDraw?: PlacedMark['draw'] | undefined;
    /** Accessible name of the clicked trade's item */
    readonly selectedLabel?: string | undefined;
}

/** The shops of the results */
export interface ResultShops {
    /** Every shop in the results, in their order */
    readonly shops: readonly ResultShop[];
    /** The shop at the focus location, if the results have one there */
    readonly focused: ResultShop | undefined;
}

/** A shop's place in the world (and optionally the clicked trade row's key) */
export type ShopPosition = Pick<ShopLocation, 'x' | 'y' | 'z' | 'world'> & {
    readonly tradeKey?: string | undefined;
};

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
    return { x, y, z, world, key, draw, open, ...(noun && { noun }), shopName: title, shopOwner: undefined, best: undefined, results: [], kind: 'place' };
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
    return { x, y, z, world, shopName, shopOwner, best, results, kind: kindOf(first) };
}

/**
 * Group the results by shop location: every shop of the results
 * @param results - Results in their shown order
 * @param getDeviation - A trade's Deal %, if known
 * @param focus - A shop to find among them, e.g. the one of a clicked row
 * @returns Shops with their trades and best deal, and the focused shop
 *
 * @example
 * aggregateResultShops(results, getDeviation).shops[0]?.kind // 'player'
 */
export function aggregateResultShops(
    results: readonly FilterResult[],
    getDeviation: (trade: Trade) => DeviationResult | undefined,
    focus?: ShopPosition,
): ResultShops {
    const byLocation = new Map<string, { readonly first: Trade; readonly results: FilterResult[] }>();
    for (const result of results) {
        const key = positionKey(result.trade);
        const group = byLocation.get(key);
        if (group) { group.results.push(result); } else { byLocation.set(key, { first: result.trade, results: [result] }); }
    }
    const shops = [...byLocation.values()].map(group => toResultShop(group, getDeviation));
    const focused = focus && shops.find(shop => positionKey(shop) === positionKey(focus));
    return { shops, focused };
}

/**
 * A shop that has none of the results, to show it on the results map anyway
 * @param shop - Its location, name and owner
 * @returns The shop without results or deal
 */
export function toShopWithoutResults(shop: ShopLocation): ResultShop {
    const { x, y, z, world, shopName, shopOwner } = shop;
    return { x, y, z, world, shopName, shopOwner, best: undefined, results: [], kind: kindOf(shop) };
}

/**
 * What a shop's dot is
 * @param shop - Its owner
 * @returns An admin shop, or a player's
 */
function kindOf(shop: Readonly<Pick<Trade, 'shopOwner'>>): DotKind {
    return isAdminShop(shop) ? 'admin' : 'player';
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
