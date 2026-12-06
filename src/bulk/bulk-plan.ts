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

import { getStackKey } from '../chest-space.js';
import { isTradable } from '../library.js';
import { isAdminShop } from '../search/shop-filter.js';
import { getTradeKey } from '../trade-key.js';
import type { Item, Trade } from '../types.js';
import { type ItemComponent, toBaseUnit } from '../valuation/item-identity.js';
import { getSoldStack, toItemKey, toPlainKey } from './bulk-item.js';
import { convertCost, type CurrencyConverter, getCostComponents, isPaidInCurrency } from './bulk-rates.js';

/** Relative difference below which two costs count as equal */
const COST_TOLERANCE = 1e-9;

/** How to plan */
export interface BulkPlanOptions {
    /** Trades never to use or count, e.g. in shops the player hid (ADR-042) */
    readonly isHidden?: ((trade: Readonly<Trade>) => boolean) | undefined;
    /**
     * What counts as money in a cost (`createCurrencyTest`): offers paid in
     * anything else are only used for an item no offer sells for money.
     * Without it every offer counts.
     */
    readonly isCurrency?: ((item: Readonly<Item>) => boolean) | undefined;
}

/** Something to buy */
export interface BulkNeed {
    /** The item: a plain one by valuation name, display name or Minecraft id (`minecraft:oak_log`); the name of an exact stack */
    readonly item: string;
    /** How many, in units of that item (blocks for "Diamond block") */
    readonly amount: number;
    /**
     * An item that is not plain (a seller's name, lore, enchantments), by
     * its exact stack (`getSoldStack().stack`): only that stack fills the
     * need, never a block or shulker box of it, and never a plain item
     */
    readonly stack?: string | undefined;
}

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

/** A trade that can supply a need */
interface Offer {
    readonly trade: Trade;
    readonly key: string;
    /** Base units of the need's item one purchase gives */
    readonly units: number;
    /** The shop's pile of the stack the trade hands out, shared with its other trades of that stack */
    readonly pile: string;
    /** Stacks (`resultItem.amount`) one purchase takes from the pile */
    readonly draw: number;
    /** Purchases the trade allows on its own: its stock, unlimited at admin shops */
    readonly limit: number;
    /** Items in the pile before any purchase: unlimited at admin shops */
    readonly pileSize: number;
    readonly cost: readonly ItemComponent[];
    readonly value: number;
    readonly estimated: boolean;
}

/** Items left in each pile, by pile key; a pile not in it is still full */
type Piles = ReadonlyMap<string, number>;

/** Purchases of each offer in a (partial) plan, and what it costs */
interface Fill {
    readonly picks: readonly (readonly [Offer, number])[];
    readonly value: number;
    /** Base units still missing; 0 or less once covered (below 0: overshoot) */
    readonly remaining: number;
}

/**
 * The identity a need matches: its exact stack, or the plain item it names
 * @param need - The need
 * @returns Key as {@link getSoldStack} gives it
 */
function getNeedKey(need: Pick<BulkNeed, 'item' | 'stack'>): string {
    return need.stack ?? toPlainKey(need.item);
}

/**
 * Units of an item a trade gives per purchase
 * @param trade - Trade
 * @param key - The item's identity ({@link getNeedKey})
 * @returns Units (base units for a plain item), or 0 when the trade sells something else
 */
function getUnitsOf(trade: Readonly<Trade>, key: string): number {
    const sold = getSoldStack(trade.resultItem);
    return sold?.key === key ? sold.units : 0;
}

/**
 * The pile a trade draws on: the stack it hands out, in its shop
 * @param trade - Trade
 * @returns Pile key: shop location and stack identity (`getStackKey`)
 */
function getPileKey(trade: Readonly<Trade>): string {
    return `${trade.x},${trade.y},${trade.z},${trade.world}|${getStackKey(trade.resultItem)}`;
}

/**
 * How much each shop holds of each stack it hands out: the largest stock ×
 * amount among the trades drawing on it, as `getMinimumSlots` counts it
 * (chest-space.ts, ADR-038)
 * @param trades - Trades
 * @returns Items per pile key
 */
function getPileSizes(trades: readonly Trade[]): ReadonlyMap<string, number> {
    const sizes = new Map<string, number>();
    for (const trade of trades) {
        const key = getPileKey(trade);
        sizes.set(key, Math.max(sizes.get(key) ?? 0, trade.stock * trade.resultItem.amount));
    }
    return sizes;
}

/**
 * Purchases an offer still allows: its own stock, and what is left in its pile
 * @param offer - Offer
 * @param piles - Items left per pile
 * @returns Purchases
 */
function getAvailable(offer: Offer, piles: Piles): number {
    const left = piles.get(offer.pile) ?? offer.pileSize;
    return Math.min(offer.limit, Math.floor(left / offer.draw));
}

/**
 * Take purchases of an offer from its pile
 * @param piles - Items left per pile
 * @param offer - Offer
 * @param purchases - Purchases made
 * @returns The piles after them
 */
function drawFrom(piles: Piles, offer: Offer, purchases: number): Piles {
    if (purchases <= 0) { return piles; }
    const left = (piles.get(offer.pile) ?? offer.pileSize) - purchases * offer.draw;
    return new Map([...piles, [offer.pile, left]]);
}

/** The offers for one item, and the ones left out */
interface OfferSet {
    readonly offers: readonly Offer[];
    readonly unpriced: number;
    readonly chestFull: number;
    readonly paidInGoods: number;
    readonly goodsOnly: boolean;
}

/**
 * A trade as an offer, priced in the reference currency
 * @param trade - Tradable trade
 * @param units - Base units of the item it gives per purchase
 * @param converter - Converter into the reference currency
 * @param pileSizes - Items each shop holds per stack ({@link getPileSizes})
 * @returns The offer, or undefined when its cost has no rate
 */
function toOffer(trade: Trade, units: number, converter: CurrencyConverter, pileSizes: ReadonlyMap<string, number>): Offer | undefined {
    const cost = getCostComponents(trade);
    if (!cost) { return undefined; }
    const converted = convertCost(cost, converter);
    if (!converted) { return undefined; }
    const admin = isAdminShop(trade);
    const pile = getPileKey(trade);
    return {
        trade, units, pile, cost,
        ...converted,
        key: getTradeKey(trade),
        draw: Math.max(1, trade.resultItem.amount),
        limit: admin ? Number.POSITIVE_INFINITY : trade.stock,
        pileSize: admin ? Number.POSITIVE_INFINITY : pileSizes.get(pile) ?? 0,
    };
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
    const matching = trades.filter(trade => getUnitsOf(trade, key) > 0);
    const pileSizes = getPileSizes(matching);
    for (const trade of matching) {
        const units = trade.stock > 0 ? getUnitsOf(trade, key) : 0;
        if (units > 0 && !isTradable(trade)) {
            chestFull++;
        } else if (units > 0) {
            const offer = toOffer(trade, units, converter, pileSizes);
            if (offer) { offers.push(offer); } else { unpriced.push(trade); }
        }
    }
    return { chestFull, ...preferCurrency(offers, unpriced, isCurrency) };
}

/**
 * The offers paid in currency, cheapest per unit first; all of them when
 * none is, so an item only sold for goods still gets a plan. An offer paid
 * in goods without a rate counts as paid in goods, the reason that matters.
 * @param offers - Priced offers
 * @param unpriced - Trades whose cost has no rate
 * @param isCurrency - What counts as money; without it every offer counts
 * @returns The offers to plan with, and how many are left out for being paid in goods or without a rate
 */
function preferCurrency(offers: readonly Offer[], unpriced: readonly Trade[], isCurrency: BulkPlanOptions['isCurrency']): Omit<OfferSet, 'chestFull'> {
    const paid = isCurrency ? offers.filter(offer => isPaidInCurrency(offer.trade, isCurrency)) : offers;
    const goodsOnly = paid.length === 0 && offers.length > 0;
    const used = goodsOnly ? offers : paid;
    const unpricedGoods = isCurrency && !goodsOnly ? unpriced.filter(trade => !isPaidInCurrency(trade, isCurrency)).length : 0;
    return {
        goodsOnly,
        offers: used.toSorted(compareOffers),
        paidInGoods: offers.length - used.length + unpricedGoods,
        unpriced: unpriced.length - unpricedGoods,
    };
}

/**
 * Cheapest per unit first; then firm rates before estimates, smaller lots
 * (less overshoot), more stock, and the trade key, so a plan never depends
 * on the order of the shop data
 * @param a - Offer
 * @param b - Offer
 * @returns Sort order
 */
function compareOffers(a: Offer, b: Offer): number {
    const priceA = a.value / a.units;
    const priceB = b.value / b.units;
    if (!nearlyEqual(priceA, priceB)) { return priceA - priceB; }
    return Number(a.estimated) - Number(b.estimated)
        || a.units - b.units
        || b.limit - a.limit
        || a.key.localeCompare(b.key);
}

function nearlyEqual(a: number, b: number): boolean {
    return Math.abs(a - b) <= COST_TOLERANCE * Math.max(Math.abs(a), Math.abs(b));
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
    const amount = Number.isFinite(need.amount) ? Math.max(0, Math.ceil(need.amount)) : 0;
    // An exact stack counts in stacks of itself; a plain item in base units (a Diamond block is 9 Diamond)
    const base = need.stack === undefined ? toBaseUnit(toItemKey(need.item), 1) : { name: need.item, amount: 1 };
    const wanted = amount * base.amount;
    const { offers, unpriced, chestFull, paidInGoods, goodsOnly } = findOffers(trades, getNeedKey(need), converter, isCurrency);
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
        need, lines, wanted, received, unpriced, chestFull, paidInGoods, goodsOnly,
        name: capitalize(base.name),
        unitSize: base.amount,
        shortfall: Math.max(0, wanted - received),
    };
    return { plan, piles: after };
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The trades that sell an item, in stock or not: what a plan for it can
 * draw on, so a dialog can plan an item again and again without going
 * through all trades
 * @param trades - All trades
 * @param item - The item: a plain one by name or Minecraft id, or an exact stack
 * @returns The trades that sell it (a plain item also as its block or an unnamed shulker box of it)
 */
export function findItemTrades(trades: readonly Trade[], item: Pick<BulkNeed, 'item' | 'stack'>): readonly Trade[] {
    return findTradesSelling(trades, [item]);
}

/**
 * The trades that sell any of some items, in stock or not, in one pass over
 * the trades: what a plan for a list of needs can draw on
 * @param trades - All trades
 * @param items - The items: plain ones by name or Minecraft id, or exact stacks
 * @returns The trades that sell one of them
 */
export function findTradesSelling(trades: readonly Trade[], items: readonly Pick<BulkNeed, 'item' | 'stack'>[]): readonly Trade[] {
    const keys = new Set(items.map(item => getNeedKey(item)));
    return trades.filter((trade) => {
        const sold = getSoldStack(trade.resultItem);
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
 * const plan = planBulkPurchase([{ item: 'Diamond', amount: 128 }], trades, createCurrencyConverter(valuation, 'Emerald'));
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

    const totals = new Map<string, ItemComponent>();
    let referenceTotal = 0;
    let estimated = false;
    for (const line of planned.flatMap(plan => plan.lines)) {
        for (const component of line.costPerPurchase) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * line.purchases });
        }
        referenceTotal += line.valuePerPurchase * line.purchases;
        estimated ||= line.estimated;
    }
    return { estimated, referenceTotal, reference: converter.reference, needs: planned, totals: [...totals.values()] };
}
