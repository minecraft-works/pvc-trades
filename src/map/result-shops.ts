/**
 * The shops of the current results, for the results map (ADR-043): one entry
 * per shop location (not per trade), in the order the results list them,
 * with the shop's matching trades and its best Deal %. Pure.
 *
 * @module map/result-shops
 */

import type { ShopLocation } from '../search/shop-filter.js';
import type { DeviationResult, FilterResult, Trade } from '../types.js';
import { getWorldId } from './map-math.js';

/** How a shop's best deal colours its marker: below market, above it, or not judged */
export type DealTone = 'good' | 'bad' | 'none';

/** A shop on the results map */
export interface ResultShop extends ShopLocation {
    /** The shop's trades among the results, in their order */
    readonly results: readonly FilterResult[];
    /** Its best Deal % among them, if any can be judged and bought */
    readonly best: DeviationResult | undefined;
    readonly tone: DealTone;
}

/** The shops of the results, capped */
export interface ResultShops {
    /** The first `maxShops` shops in the results' order */
    readonly shops: readonly ResultShop[];
    /** All shops in the results */
    readonly total: number;
}

/**
 * Group the results by shop location
 * @param results - Results in their shown order
 * @param getDeviation - A trade's Deal %, if known
 * @param maxShops - Most shops to keep (the first ones in the results' order)
 * @returns Shops with their trades and best deal, and how many there were
 *
 * @example
 * aggregateResultShops(results, getDeviation, 300).shops[0]?.tone // 'good'
 */
export function aggregateResultShops(
    results: readonly FilterResult[],
    getDeviation: (trade: Trade) => DeviationResult | undefined,
    maxShops: number,
): ResultShops {
    const byLocation = new Map<string, { readonly first: Trade; readonly results: FilterResult[] }>();
    for (const result of results) {
        const { x, y, z, world } = result.trade;
        const key = `${String(x)},${String(y)},${String(z)},${getWorldId(world)}`;
        const group = byLocation.get(key);
        if (group) { group.results.push(result); } else { byLocation.set(key, { first: result.trade, results: [result] }); }
    }
    const shops = [...byLocation.values()].slice(0, maxShops).map(({ first, results: shopResults }): ResultShop => {
        const best = findBestDeal(shopResults, getDeviation);
        const { x, y, z, world, shopName, shopOwner } = first;
        return { x, y, z, world, shopName, shopOwner, best, results: shopResults, tone: toneOf(best) };
    });
    return { shops, total: byLocation.size };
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
 * The colour of a grouped dot: the best deal among its shops
 * @param shops - Shops drawn as one dot
 * @returns The tone of the lowest Deal % among them
 *
 * @example
 * groupTone([pricey, cheap]) // 'good'
 */
export function groupTone(shops: readonly ResultShop[]): DealTone {
    let best: DeviationResult | undefined;
    for (const shop of shops) {
        if (shop.best && (!best || shop.best.percent < best.percent)) { best = shop.best; }
    }
    return toneOf(best);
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
