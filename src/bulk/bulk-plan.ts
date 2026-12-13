/**
 * Bulk buy planner (ADR-041): "I need N of X". Picks the cheapest offers
 * for a list of needs and how often to make each trade. Pure.
 *
 * Offers are the tradable trades (in stock, chest not full, ADR-038) that
 * sell exactly the item (bulk-item.ts `getSoldStack`): a plain item also as
 * its block or an unnamed shulker box of it, counted in base units (a
 * Diamond block is 9 Diamond, ADR-019), anything named, with lore or
 * enchanted only as that exact stack; admin
 * shops have unlimited stock (ADR-024). Each offer's cost per purchase is
 * converted into one reference currency (bulk-rates.ts) and offers are
 * filled cheapest per unit first, in whole purchases within stock. When the
 * last purchase of an offer would overshoot, it is bought only if that is
 * no dearer than covering the rest with the next offers.
 *
 * Trades of one shop that hand out the same stack (lots of 1 and of 64, or
 * prices in two currencies) draw on one pile: its size is the largest stock
 * × amount among them, as chest-space.ts counts it, and every purchase takes
 * its amount from it. Needs are planned in order and share those piles.
 *
 * Given what counts as money (`isCurrency`, bulk-rates.ts), offers paid in
 * goods (logs, cobblestone, a shulker box of hay) are left out and counted,
 * unless no offer of the item is paid in money: then they are all there is.
 *
 * Travel is not weighed: the plan is the cheapest, wherever the shops are.
 * Shops the player hid (ADR-042) are left out, as if they had no trades.
 *
 * @module bulk/bulk-plan
 */

import { isTradable } from '../library.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { ItemComponent } from '../valuation/item-identity.js';
import { getSoldStack } from './bulk-item.js';
import { type BulkLot, type BulkNeed, type BulkPlanOptions, compareLotTies, getNeedKey, type LotChoice, measureNeed, nearlyEqual, preferMoney, sumLines } from './bulk-lots.js';
import { drawFrom, getAvailable, getPileSizes, type Piles, toPileDraw } from './bulk-piles.js';
import { convertCost, type CurrencyConverter, getCostComponents, isPaidInCurrency } from './bulk-rates.js';

/** One trade of a plan */
export interface BulkPlanLine {
    readonly trade: Trade;
    /** Times to make the trade: the cart quantity */
    readonly purchases: number;
    /** Base units of the item one purchase gives */
    readonly unitsPerPurchase: number;
    /** What one purchase costs, per currency in base units */
    readonly costPerPurchase: readonly ItemComponent[];
    /** What one purchase costs in the reference currency */
    readonly valuePerPurchase: number;
    /** The conversion into the reference currency is an estimate ("≈") */
    readonly estimated: boolean;
}

/** The plan for one need */
export interface BulkNeedPlan {
    readonly need: BulkNeed;
    /** Valuation name of the item in base units, e.g. "Diamond" for a need of Diamond blocks */
    readonly name: string;
    /** Base units in one unit of the need's item (9 for a Diamond block) */
    readonly unitSize: number;
    /** Base units needed */
    readonly wanted: number;
    /** Base units the plan buys (more than wanted when whole purchases overshoot) */
    readonly received: number;
    /** Base units no offer could supply */
    readonly shortfall: number;
    /** Trades to make, cheapest per unit first */
    readonly lines: readonly BulkPlanLine[];
    /** Offers left out because their cost has no rate into the reference currency */
    readonly unpriced: number;
    /** Offers left out because the shop's chest is full (ADR-038) */
    readonly chestFull: number;
    /** Offers left out because they are paid in goods, not money (`BulkPlanOptions.isCurrency`) */
    readonly paidInGoods: number;
    /** No offer is paid in money, so the plan uses the ones paid in goods */
    readonly goodsOnly: boolean;
}

/** A plan for a list of needs */
export interface BulkPlan {
    /** Reference currency in base units */
    readonly reference: string;
    readonly needs: readonly BulkNeedPlan[];
    /** Total cost per currency, in base units */
    readonly totals: readonly ItemComponent[];
    /** Total cost in the reference currency */
    readonly referenceTotal: number;
    /** Some cost was converted at an estimated rate */
    readonly estimated: boolean;
}

/** A trade that can supply a need (its units: of the need's item one purchase gives), and what each purchase takes from the shop's pile of the stack it hands out */
interface Offer extends BulkLot {
    readonly cost: readonly ItemComponent[];
}

/** Purchases of each offer in a (partial) plan, and what it costs */
interface Fill {
    readonly picks: readonly (readonly [Offer, number])[];
    readonly value: number;
    /** Base units still missing; 0 or less once covered (below 0: overshoot) */
    readonly remaining: number;
}

/**
 * Units of an item a trade gives per purchase
 * @param trade - Trade
 * @param key - The item's identity ({@link getNeedKey})
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Units (base units for a plain item), or 0 when the trade sells something else
 */
function getUnitsOf(trade: Readonly<Trade>, key: string, blockConversions: Readonly<BlockConversions>): number {
    const sold = getSoldStack(trade.resultItem, blockConversions);
    return sold?.key === key ? sold.units : 0;
}

/** The offers for one item, cheapest per unit first, and the ones left out */
interface OfferSet extends LotChoice<Offer> {
    readonly chestFull: number;
}

/**
 * A trade as an offer, priced in the reference currency
 * @param trade - Tradable trade
 * @param units - Base units of the item it gives per purchase
 * @param converter - Converter into the reference currency
 * @param pileSizes - Items each shop holds per stack (`getPileSizes`)
 * @returns The offer, or undefined when its cost has no rate
 */
function toOffer(trade: Trade, units: number, converter: CurrencyConverter, pileSizes: ReadonlyMap<string, number>): Offer | undefined {
    const cost = getCostComponents(trade, converter.blockConversions);
    if (!cost) { return undefined; }
    const converted = convertCost(cost, converter);
    if (!converted) { return undefined; }
    return { trade, units, cost, ...converted, ...toPileDraw(trade, pileSizes), key: getTradeKey(trade) };
}

/**
 * The trades that sell an item, priced in the reference currency, cheapest per unit first
 * @param trades - All trades
 * @param key - The item's identity ({@link getNeedKey})
 * @param converter - Converter into the reference currency
 * @param isCurrency - What counts as money; without it every offer counts
 * @returns Offers and the counts of those left out
 */
function findOffers(trades: readonly Trade[], key: string, converter: CurrencyConverter, isCurrency: BulkPlanOptions['isCurrency']): OfferSet {
    const offers: Offer[] = [];
    const unpriced: Trade[] = [];
    let chestFull = 0;
    const matching = trades.filter(trade => getUnitsOf(trade, key, converter.blockConversions) > 0);
    const pileSizes = getPileSizes(matching);
    for (const trade of matching) {
        const units = trade.stock > 0 ? getUnitsOf(trade, key, converter.blockConversions) : 0;
        if (units > 0 && !isTradable(trade)) {
            chestFull++;
        } else if (units > 0) {
            const offer = toOffer(trade, units, converter, pileSizes);
            if (offer) { offers.push(offer); } else { unpriced.push(trade); }
        }
    }
    const choice = preferMoney(offers, unpriced, isCurrency ? trade => isPaidInCurrency(trade, isCurrency) : undefined);
    return { ...choice, chestFull, lots: choice.lots.toSorted(compareOffers) };
}

/**
 * Cheapest per unit first; then as `compareLotTies` (smaller lots: less overshoot)
 * @param a - Offer
 * @param b - Offer
 * @returns Sort order
 */
function compareOffers(a: Offer, b: Offer): number {
    const priceA = a.value / a.units;
    const priceB = b.value / b.units;
    return nearlyEqual(priceA, priceB) ? compareLotTies(a, b) : priceA - priceB;
}

/**
 * Fill `remaining` from the offers at `index` onwards: whole purchases that
 * fit, then one overshooting purchase of this offer if that costs no more
 * than covering the rest with the later offers
 * @param offers - Offers, cheapest per unit first
 * @param piles - Items left per pile
 * @param index - First offer to use
 * @param remaining - Base units still needed
 * @returns The fill
 */
function fill(offers: readonly Offer[], piles: Piles, index: number, remaining: number): Fill {
    const offer = offers[index];
    if (remaining <= 0 || !offer) { return { picks: [], value: 0, remaining }; }
    const available = getAvailable(offer, piles);
    const whole = Math.min(available, Math.floor(remaining / offer.units));
    const left = remaining - whole * offer.units;
    const rest = fill(offers, drawFrom(piles, offer, whole), index + 1, left);
    const withRest = prepend(offer, whole, rest);
    if (left <= 0 || whole >= available) { return withRest; }
    const roundedUp = prepend(offer, whole + 1, { picks: [], value: 0, remaining: left - offer.units });
    return isBetter(roundedUp, withRest) ? roundedUp : withRest;
}

function prepend(offer: Offer, purchases: number, rest: Fill): Fill {
    if (purchases <= 0) { return rest; }
    return {
        picks: [[offer, purchases], ...rest.picks],
        value: rest.value + purchases * offer.value,
        remaining: rest.remaining,
    };
}

/**
 * Whether a fill beats another: covering the need first, then the lower
 * cost, then the smaller overshoot
 * @param a - Candidate
 * @param b - Current choice
 * @returns True when `a` is better
 */
function isBetter(a: Fill, b: Fill): boolean {
    const coversA = a.remaining <= 0;
    const coversB = b.remaining <= 0;
    if (coversA !== coversB) { return coversA; }
    if (!nearlyEqual(a.value, b.value)) { return a.value < b.value; }
    return a.remaining > b.remaining;
}

/**
 * Plan one need, drawing the purchases it makes from the shops' piles
 * @param need - The need
 * @param trades - All trades
 * @param converter - Converter into the reference currency
 * @param piles - Items left per pile, before this need
 * @param isCurrency - What counts as money
 * @returns The need's plan, and the piles after it
 */
function planNeed(need: BulkNeed, trades: readonly Trade[], converter: CurrencyConverter, piles: Piles, isCurrency: BulkPlanOptions['isCurrency']): { readonly plan: BulkNeedPlan; readonly piles: Piles } {
    const { name, unitSize, units: wanted } = measureNeed(need, converter.blockConversions);
    const { lots: offers, unpriced, chestFull, paidInGoods, goodsOnly } = findOffers(trades, getNeedKey(need, converter.blockConversions), converter, isCurrency);
    const { picks } = fill(offers, piles, 0, wanted);

    let after = piles;
    const lines = picks.map(([offer, purchases]): BulkPlanLine => {
        after = drawFrom(after, offer, purchases);
        return {
            purchases,
            trade: offer.trade,
            unitsPerPurchase: offer.units,
            costPerPurchase: offer.cost,
            valuePerPurchase: offer.value,
            estimated: offer.estimated,
        };
    });
    const received = lines.reduce((sum, line) => sum + line.purchases * line.unitsPerPurchase, 0);
    const plan: BulkNeedPlan = {
        need, lines, wanted, received, unpriced, chestFull, paidInGoods, goodsOnly, name, unitSize,
        shortfall: Math.max(0, wanted - received),
    };
    return { plan, piles: after };
}

/**
 * The trades that sell an item, in stock or not: what a plan for it can
 * draw on, so a dialog can plan an item again and again without going
 * through all trades
 * @param trades - All trades
 * @param item - The item: a plain one by name or Minecraft id, or an exact stack
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The trades that sell it (a plain item also as its block or an unnamed shulker box of it)
 */
export function findItemTrades(trades: readonly Trade[], item: Pick<BulkNeed, 'item' | 'stack'>, blockConversions: Readonly<BlockConversions>): readonly Trade[] {
    return findTradesSelling(trades, [item], blockConversions);
}

/**
 * The trades that sell any of some items, in stock or not, in one pass over
 * the trades: what a plan for a list of needs can draw on
 * @param trades - All trades
 * @param items - The items: plain ones by name or Minecraft id, or exact stacks
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The trades that sell one of them
 */
export function findTradesSelling(
    trades: readonly Trade[],
    items: readonly Pick<BulkNeed, 'item' | 'stack'>[],
    blockConversions: Readonly<BlockConversions>
): readonly Trade[] {
    const keys = new Set(items.map(item => getNeedKey(item, blockConversions)));
    return trades.filter((trade) => {
        const sold = getSoldStack(trade.resultItem, blockConversions);
        return sold !== undefined && keys.has(sold.key);
    });
}

/**
 * Plan the cheapest purchases for a list of needs
 * @param needs - Items and amounts, e.g. a schematic's material list
 * @param trades - All trades
 * @param converter - Converter into the reference currency (bulk-rates.ts)
 * @param options - Trades to leave out, and what counts as money
 * @returns The plan: trades and purchases per need, totals per currency and in the reference currency
 *
 * @example
 * const plan = planBulkPurchase([{ item: 'Diamond', amount: 128 }], trades, createCurrencyConverter(valuation, 'Emerald', blockConversions));
 * plan.needs[0].lines; // [{ trade, purchases: 2, unitsPerPurchase: 64, … }]
 */
export function planBulkPurchase(needs: readonly BulkNeed[], trades: readonly Trade[], converter: CurrencyConverter, options: BulkPlanOptions = {}): BulkPlan {
    const { isHidden, isCurrency } = options;
    const usable = isHidden ? trades.filter(trade => !isHidden(trade)) : trades;
    let piles: Piles = new Map();
    const planned = needs.map((need) => {
        const result = planNeed(need, usable, converter, piles, isCurrency);
        piles = result.piles;
        return result.plan;
    });
    const sums = sumLines(planned.flatMap(plan => plan.lines), line => line.costPerPurchase);
    return { ...sums, reference: converter.reference, needs: planned };
}
