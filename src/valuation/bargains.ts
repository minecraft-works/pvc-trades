/**
 * Bargains
 *
 * Offers of expensive items and currencies far below what the other owners
 * ask (ADR-059): the deals that make a real difference, like a vote diamond
 * for 3 playtime certificates where the rest ask 4 to 8. An offer is compared
 * with the market price of the other owners selling the same item for the
 * same currency (each owner counted once, at their cheapest; stock-weighted
 * `reasonablePrice`, ADR-069), not with the
 * market's reference price: that needs more independent shops than rare
 * items have, so their Deal % is only an estimate (ADR-018, ADR-037). The
 * saving is valued in emeralds, so a bargain in certificates and one in
 * diamonds rank on one scale.
 *
 * @module valuation/bargains
 */

import { currencyDisplayName, formatAmount, getResultTitle } from '../formatting.js';
import { isTradable } from '../library.js';
import { getRealStock } from '../search/shop-filter.js';
import { getCostParts } from '../trade-cost.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { isSameShopOrOwner } from './flips.js';
import { getPairKey, getPairPrice, type PairLot } from './item-identity.js';
import { reasonablePrice } from './market-price.js';
import { presentAmount } from './rate-presentation.js';
import type { PriceEntry } from './statistics.js';

/** An offer far below what the other owners ask */
export interface Bargain {
    /** The cheapest offer of its item for its currency */
    readonly trade: Trade;
    /** Its lot in base units (valuation names) */
    readonly lot: PairLot;
    /** What the other owners ask per item: the stock-weighted market price of their cheapest offers (ADR-069), in base units of the currency */
    readonly usualPrice: number;
    /** How many other owners sell the item for the currency */
    readonly owners: number;
    /** Below the usual price, e.g. 0.5 = half of it */
    readonly discount: number;
    /** Currency saved by one use of the trade, in base units */
    readonly saving: number;
    /** The same saving in emeralds, at most what one use gives is worth */
    readonly savingValue: number;
    /** Other shops that ask the same price */
    readonly samePrice: number;
}

/** Tuning for {@link findBargains} */
export interface BargainOptions {
    /** Market value of one unit of an item, in emeralds */
    readonly getValue: (name: string) => number | undefined;
    /** Whether an item is a currency: a bargain in one counts whatever its unit value */
    readonly isCurrency: (name: string) => boolean;
    /** Emerald value of a diamond: the thresholds are in diamonds */
    readonly diamondValue: number;
    /** Block conversions (valuation settings): prices are compared in base units */
    readonly blockConversions: Readonly<BlockConversions>;
    /** Trades never used: shops the player hid (ADR-042) */
    readonly isHidden?: ((trade: Trade) => boolean) | undefined;
    /** Smallest discount below the usual price (default 0.15) */
    readonly minDiscount?: number;
    /** Smallest saving per use, in diamonds (default 5) */
    readonly minSaving?: number;
    /** Least an item that is no currency is worth, in diamonds each (default 2) */
    readonly minItemValue?: number;
}

const DEFAULTS = { minDiscount: 0.15, minSaving: 5, minItemValue: 2 } as const;

/** Prices within this fraction are the same price */
const SAME_PRICE = 1e-9;

interface Offer {
    readonly trade: Trade;
    readonly lot: PairLot;
}

/**
 * A trade's lot when it can be a bargain or set a usual price
 * @param trade - Trade
 * @param options - Hidden shops and block conversions
 * @returns Its lot, or undefined when out of stock, hidden, of two costs or swapping an item for itself
 */
function usableLot(trade: Trade, options: BargainOptions): PairLot | undefined {
    if (!isTradable(trade) || options.isHidden?.(trade) === true) { return undefined; }
    const lot = getPairPrice(trade, options.blockConversions);
    return lot && lot.costAmount > 0 && lot.resultName.toLowerCase() !== lot.costName.toLowerCase() ? lot : undefined;
}

function collectByPair(trades: readonly Trade[], options: BargainOptions): ReadonlyMap<string, readonly Offer[]> {
    const byPair = new Map<string, Offer[]>();
    for (const trade of trades) {
        const lot = usableLot(trade, options);
        if (!lot) { continue; }
        const key = getPairKey(lot.resultName, lot.costName);
        const offers = byPair.get(key);
        if (offers) { offers.push({ trade, lot }); } else { byPair.set(key, [{ trade, lot }]); }
    }
    return byPair;
}

/**
 * The cheapest offer; of equal prices the one with the most stock (admin shops never run out)
 * @param offers - Offers of one pair
 * @returns The offer, or undefined for none
 */
function cheapest(offers: readonly Offer[]): Offer | undefined {
    const stock = (offer: Offer): number => getRealStock(offer.trade) ?? Number.POSITIVE_INFINITY;
    return offers.toSorted((a, b) => (a.lot.price - b.lot.price) || (stock(b) - stock(a)))[0];
}

/**
 * Each other owner's cheapest price: an owner with many shops counts once
 * @param offers - Offers of one pair
 * @param best - The offer they are compared with
 * @returns Prices per item, one per other owner (or ownerless shop)
 */
function otherOwnersEntries(offers: readonly Offer[], best: Offer): { readonly entries: readonly PriceEntry[]; readonly owners: number } {
    const owners = new Set<string>();
    const entries: PriceEntry[] = [];
    for (const offer of offers) {
        if (isSameShopOrOwner(offer.trade, best.trade)) { continue; }
        const { trade, lot } = offer;
        const owner = trade.shopOwner?.toLowerCase() ?? `${String(trade.x)},${String(trade.y)},${String(trade.z)},${trade.world}`;
        owners.add(owner);
        entries.push({
            price: lot.price,
            x: trade.x,
            y: trade.y,
            z: trade.z,
            owner: trade.shopOwner,
            stock: trade.displayStock === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : trade.displayStock * lot.resultAmount,
        });
    }
    return { entries, owners: owners.size };
}

function isValuable(lot: PairLot, options: BargainOptions): boolean {
    if (options.isCurrency(lot.resultName)) { return true; }
    const value = options.getValue(lot.resultName);
    return value !== undefined && value >= (options.minItemValue ?? DEFAULTS.minItemValue) * options.diamondValue;
}

function evaluate(offers: readonly Offer[], options: BargainOptions): Bargain | undefined {
    const best = cheapest(offers);
    if (!best || !isValuable(best.lot, options)) { return undefined; }
    const others = otherOwnersEntries(offers, best);
    const usualPrice = reasonablePrice(others.entries);
    const costValue = options.getValue(best.lot.costName);
    const itemValue = options.getValue(best.lot.resultName);
    if (usualPrice === undefined || costValue === undefined || itemValue === undefined) { return undefined; }

    const { lot } = best;
    const discount = 1 - lot.price / usualPrice;
    const saving = (usualPrice - lot.price) * lot.resultAmount;
    // A lone dear offer must not make a bargain worth more than what it gives
    const savingValue = Math.min(saving * costValue, lot.resultAmount * itemValue);
    if (discount < (options.minDiscount ?? DEFAULTS.minDiscount)
        || savingValue < (options.minSaving ?? DEFAULTS.minSaving) * options.diamondValue) { return undefined; }
    const samePrice = offers.filter(offer => offer !== best && Math.abs(offer.lot.price - lot.price) <= SAME_PRICE * lot.price).length;
    return { usualPrice, discount, saving, savingValue, samePrice, lot, trade: best.trade, owners: others.owners };
}

/**
 * Find the bargains: for each item and currency, the cheapest offer when it
 * is at least `minDiscount` below the other owners' market price, saves at
 * least `minSaving` diamonds a use and sells a currency or an item worth at
 * least `minItemValue` diamonds. Only tradable, single-cost offers outside
 * hidden shops count, as offers and as the usual price.
 *
 * @param trades - All trades
 * @param options - Values, thresholds and hidden shops
 * @returns Bargains, the most saved (in emeralds) first
 *
 * @example
 * // Ann sells an elytra for 1 playtime certificate; Ben, Cy and Dee ask 2
 * findBargains(trades, options)[0]; // { trade: Ann's, usualPrice: 2, discount: 0.5, saving: 1, … }
 */
export function findBargains(trades: readonly Trade[], options: BargainOptions): readonly Bargain[] {
    const bargains: Bargain[] = [];
    for (const offers of collectByPair(trades, options).values()) {
        const bargain = evaluate(offers, options);
        if (bargain) { bargains.push(bargain); }
    }
    return bargains.toSorted((a, b) => b.savingValue - a.savingValue);
}

/** A bargain as its card tells it */
export interface BargainStory {
    /** What one use of the trade takes, as the shop lists it ("3 Playtime certificate") */
    readonly give: string;
    /** What it gives ("1 Vote diamond") */
    readonly get: string;
    /** The currency saved by one use ("1 Playtime certificate", "7 Diamond block") */
    readonly saving: string;
    /** Below the usual price, in whole percent (50) */
    readonly percent: number;
    /** What the other owners usually ask for the same lot ("2 Playtime certificate") */
    readonly usual: string;
}

function formatCurrency(amount: number, currency: string, blockConversions: Readonly<BlockConversions>): string {
    const shown = presentAmount(amount, currency, blockConversions);
    return `${formatAmount(shown.amount)} ${currencyDisplayName(shown.unit)}`;
}

/**
 * Tell a bargain as its card shows it: the trade give → get as the shop
 * lists it, and the saving and usual price in the currency paid (in blocks
 * for whole numbers of blocks or large amounts)
 * @param bargain - Bargain from findBargains
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The texts of the card
 *
 * @example
 * describeBargain(bargain, conversions);
 * // { give: '1 Playtime certificate', get: '1 Elytra', saving: '1 Playtime certificate', percent: 50, usual: '2 Playtime certificate' }
 */
export function describeBargain(bargain: Bargain, blockConversions: Readonly<BlockConversions>): BargainStory {
    const { trade, lot } = bargain;
    const give = getCostParts(trade).map(part => `${part.amount.toLocaleString('en-US')} ${part.name}`).join(' + ');
    return {
        give,
        get: `${trade.resultAmount.toLocaleString('en-US')} ${getResultTitle(trade)}`,
        saving: formatCurrency(bargain.saving, lot.costName, blockConversions),
        percent: Math.round(bargain.discount * 100),
        usual: formatCurrency(bargain.usualPrice * lot.resultAmount, lot.costName, blockConversions),
    };
}
