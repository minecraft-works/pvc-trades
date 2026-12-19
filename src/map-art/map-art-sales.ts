/**
 * The search that lists a map art picture's trades in the Trades view (ADR-058
 * section 2): the name its shops sell it under, in its shop when they all are
 * in one, and how many trades that search lists. Pure.
 *
 * @module map-art/map-art-sales
 */

import { exactName } from '../search/query.js';
import { matchesShopFilter, type ShopFilter } from '../search/shop-filter.js';
import { exactResultName } from '../search/trade-filter.js';
import type { Trade } from '../types.js';
import type { GalleryPicture } from './map-art-index.js';

/** The search that lists a picture's trades */
export interface SalesSearch {
    /** The item's exact name */
    readonly name: string;
    /** Its one shop, when all its trades are there: a plain bundle's name finds every bundle of its colour */
    readonly shop: ShopFilter | undefined;
    /** How many trades the search lists */
    readonly count: number;
}

/** The trades with stock an exact Buying search lists, by the name (as `exactName` has it) it finds them by */
export type ListedSales = ReadonlyMap<string, readonly Trade[]>;

/**
 * Index the trades an exact Buying search lists by the names it finds them
 * by: the result's text or the seller's label. Trades without stock are never
 * listed
 * @param trades - Every trade the search could list (hidden shops left out)
 * @returns The index, for {@link salesSearch}
 */
export function indexListedSales(trades: readonly Trade[]): ListedSales {
    const listed = new Map<string, Trade[]>();
    for (const trade of trades) {
        if (trade.stock === 0) { continue; }
        for (const name of new Set([trade.resultText, trade.resultLabel ?? ''].map(each => exactName(each)))) {
            if (name !== '') { listed.set(name, [...(listed.get(name) ?? []), trade]); }
        }
    }
    return listed;
}

/**
 * The name most of some trades sell their item under, as an exact search finds it
 * @param trades - The trades
 * @returns The name and how many sell it so, or undefined for no trades
 */
function commonestName(trades: readonly Trade[]): { readonly name: string; readonly count: number } | undefined {
    const counts = new Map<string, number>();
    for (const trade of trades) {
        const name = exactResultName(trade);
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    let best: { name: string; count: number } | undefined;
    for (const [name, count] of counts) {
        if (!best || count > best.count) { best = { name, count }; }
    }
    return best;
}

/**
 * The one shop some trades are all in
 * @param trades - The trades
 * @returns Its filter, or undefined when they are in more shops (or none has an owner)
 */
function onlyShop(trades: readonly Trade[]): ShopFilter | undefined {
    const shops = new Set(trades.map(({ shopOwner, shopName }) => JSON.stringify([shopOwner?.toLowerCase(), shopName])));
    const [first] = trades;
    return shops.size === 1 && first?.shopOwner ? { owner: first.shopOwner, shop: first.shopName } : undefined;
}

/**
 * The search that lists a picture's trades: the name its shops sell it under
 * most often (a shop may name a picture otherwise than its sender). Only
 * when that name also finds other trades (a plain "Purple bundle") and all
 * the picture's are in one shop is the search narrowed to that shop: a name
 * of its own needs no shop pill. Only trades with stock count: the search
 * leaves out the others
 * @param picture - The picture, with its sales
 * @param listed - What the search lists by each name, to count every trade it shows (other items of that name too); without it, its own
 * @returns The search, or undefined when no shop has it in stock
 */
export function salesSearch(picture: Pick<GalleryPicture, 'sales'>, listed?: ListedSales): SalesSearch | undefined {
    const own = picture.sales.filter(trade => trade.stock > 0);
    const commonest = commonestName(own);
    if (!commonest) { return undefined; }
    const { name } = commonest;
    const byName = listed?.get(exactName(name));
    // Without the index it can't tell whether the name is the picture's alone: narrow to be safe
    const others = byName ? byName.some(trade => !own.includes(trade)) : true;
    const shop = others ? onlyShop(own) : undefined;
    const found = byName?.filter(trade => !shop || matchesShopFilter(trade, shop));
    return { name, shop, count: found?.length ?? commonest.count };
}

/**
 * How many trades a picture's search lists, in words
 * @param search - The search
 * @returns e.g. "2 trades"
 */
export function describeSales(search: Pick<SalesSearch, 'count'>): string {
    return `${String(search.count)} ${search.count === 1 ? 'trade' : 'trades'}`;
}
