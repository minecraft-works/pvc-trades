/**
 * Bulk sale planner (ADR-041): "I have N of X: where do I get the most for
 * it?" Picks the shops that pay the most for an item, and how often to make
 * each of their trades. Pure; the sale side of bulk-plan.ts.
 *
 * Buyers are the tradable trades (in stock, chest not full, ADR-038) whose
 * cost is exactly the item (bulk-item.ts `getSoldStack`, the same identity
 * rules as buying: a plain item also as its block or an unnamed shulker box
 * of it, in base units; anything named, with lore or enchanted only as that
 * exact stack), and whose result is money (`isCurrency`, bulk-rates.ts).
 * A trade that wants another item besides it is left out and counted, and
 * so is one that only turns the item into another form of itself (9
 * Diamond for a Diamond block). Buyers that pay in goods are only used when
 * nobody pays money for the item.
 *
 * A sale is planned in one **payout currency** the player picks
 * (`findPayoutCurrencies`: the currencies the item's buyers pay in, most
 * buyers first): only buyers paying in it count, ranked by the exact amount
 * they pay per unit. Exchange rates are no basis for a payout: on paper a
 * shop paying iron blocks or tokens can win, though nobody selling diamonds
 * wants iron. Without a payout currency ("Any currency"), each buyer's
 * payout is converted into one reference currency, an estimate ("≈") across
 * currencies. Buyers are filled best paying per unit first, in whole trades within
 * what the shop can pay: its stock, and its pile of the stack it pays with,
 * shared by its trades that pay the same (bulk-piles.ts); admin shops have
 * no limit (ADR-024). A trade takes its whole lot of the item, so the plan
 * never sells more than there is: what no buyer takes is the leftover.
 * Shops the player hid (ADR-042) are left out, as if they had no trades.
 *
 * @module bulk/bulk-sell
 */

import { currencyDisplayName } from '../formatting.js';
import { isTradable } from '../library.js';
import { getTradeKey } from '../trade-key.js';
import type { Item, Trade } from '../types.js';
import { getItemComponents, type ItemComponent, toBaseUnit } from '../valuation/item-identity.js';
import { getSoldStack, toItemKey, toPlainKey } from './bulk-item.js';
import { drawFrom, getAvailable, getPileSizes, type PileDraw, type Piles, toPileDraw } from './bulk-piles.js';
import type { BulkNeed, BulkPlanOptions } from './bulk-plan.js';
import { convertCost, type CurrencyConverter } from './bulk-rates.js';

/** Relative difference below which two payouts count as equal */
const VALUE_TOLERANCE = 1e-9;

/** How to plan a sale */
export interface BulkSaleOptions extends BulkPlanOptions {
    /**
     * The currency to get paid in (valuation name, "Emerald" also for
     * Emerald blocks): only buyers paying in it alone count, ranked by what
     * they pay exactly. Without it, buyers in all currencies are compared at
     * the exchange rates.
     */
    readonly payout?: string | undefined;
}

/** A currency the buyers of an item pay in */
export interface PayoutCurrency {
    /** Valuation name in base units, e.g. "Emerald" (Emerald blocks included) */
    readonly name: string;
    /** As the table names it, e.g. "Emerald", "Bb coin" */
    readonly label: string;
    /** Buyers paying in it */
    readonly buyers: number;
    /** A core currency (core_currencies.json), not a coin, token or certificate */
    readonly core: boolean;
}

/** One buyer's trade in a sale plan */
export interface BulkSaleLine {
    readonly trade: Trade;
    /** Times to make the trade: the cart quantity */
    readonly purchases: number;
    /** Base units of the item one trade takes */
    readonly unitsPerPurchase: number;
    /** What one trade pays, per currency in base units */
    readonly paidPerPurchase: readonly ItemComponent[];
    /** What one trade pays in the reference currency */
    readonly valuePerPurchase: number;
    /** The conversion into the reference currency is an estimate ("≈") */
    readonly estimated: boolean;
}

/** A plan for selling an amount of one item */
export interface BulkSalePlan {
    /** The item and amount to sell, named as a need is */
    readonly sale: BulkNeed;
    /** Valuation name of the item in base units, e.g. "Diamond" for Diamond blocks */
    readonly name: string;
    /** Base units in one unit of the sale's item (9 for a Diamond block) */
    readonly unitSize: number;
    /** Base units to sell */
    readonly offered: number;
    /** Base units the plan sells */
    readonly sold: number;
    /** Base units no buyer takes */
    readonly leftover: number;
    /** Trades to make, best paying per unit first */
    readonly lines: readonly BulkSaleLine[];
    /** Buyers left out because what they pay has no rate into the reference currency */
    readonly unpriced: number;
    /** Buyers left out because the shop's chest is full (ADR-038) */
    readonly chestFull: number;
    /** Buyers left out because they pay in goods, not money */
    readonly paidInGoods: number;
    /** Buyers left out because they want another item besides this one */
    readonly mixedCost: number;
    /** Nobody pays money for the item, so the plan uses the buyers that pay in goods */
    readonly goodsOnly: boolean;
    /** Base units the smallest lot of the buyers takes; undefined without buyers */
    readonly smallestLot: number | undefined;
    /** Reference currency in base units */
    readonly reference: string;
    /** What the plan receives per currency, in base units */
    readonly totals: readonly ItemComponent[];
    /** What the plan receives in the reference currency */
    readonly referenceTotal: number;
    /** Some payout was converted at an estimated rate */
    readonly estimated: boolean;
}

/** A trade that takes the item, priced in the reference currency */
interface Buyer extends PileDraw {
    readonly trade: Trade;
    readonly key: string;
    /** Base units of the item one trade takes */
    readonly units: number;
    readonly paid: readonly ItemComponent[];
    readonly value: number;
    readonly estimated: boolean;
    /** It pays in money */
    readonly currency: boolean;
}

/**
 * How a trade's cost relates to an item: the base units it takes when it
 * takes only that item, `mixed` when it wants another one too
 * @param trade - Trade
 * @param key - The item's identity (`getSoldStack().key`)
 * @returns Units, `mixed`, or 0 when it does not take the item
 */
function getTakenUnits(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>, key: string): number | 'mixed' {
    const costs = trade.item2 ? [trade.item1, trade.item2] : [trade.item1];
    const units = costs.map(item => getSoldStack(item)).map(sold => (sold?.key === key ? sold.units : 0));
    const taken = units.filter(count => count > 0);
    if (taken.length === 0) { return 0; }
    return taken.length < costs.length ? 'mixed' : taken.reduce((sum, count) => sum + count, 0);
}

/**
 * The identity a sale matches: its exact stack, or the plain item it names
 * @param sale - The sale
 * @returns Key as `getSoldStack` gives it
 */
function getSaleKey(sale: Pick<BulkNeed, 'item' | 'stack'>): string {
    return sale.stack ?? toPlainKey(sale.item);
}

/**
 * The trades that take an item as their cost, in stock or not: what a sale
 * plan for it can draw on, so a dialog can plan it again and again
 * without going through all trades
 * @param trades - All trades
 * @param item - The item: a plain one by name or Minecraft id, or an exact stack
 * @returns The trades that take it, alone or with another item
 */
export function findItemBuyers(trades: readonly Trade[], item: Pick<BulkNeed, 'item' | 'stack'>): readonly Trade[] {
    const key = getSaleKey(item);
    return trades.filter(trade => getTakenUnits(trade, key) !== 0);
}

/** The buyers of an item, and the ones left out */
interface BuyerSet {
    readonly buyers: readonly Buyer[];
    readonly unpriced: number;
    readonly chestFull: number;
    readonly paidInGoods: number;
    readonly mixedCost: number;
    readonly goodsOnly: boolean;
}

/**
 * The one currency a trade pays in, in base units
 * @param trade - Trade
 * @returns Valuation name ("Emerald" for Emerald blocks), or undefined for a mix or an item without a name
 */
function getPayoutName(trade: Readonly<Pick<Trade, 'resultItem'>>): string | undefined {
    const paid = getItemComponents(trade.resultItem);
    const [only] = paid ?? [];
    return paid?.length === 1 ? only?.name : undefined;
}

/**
 * Whether a trade pays in one currency alone
 * @param trade - Trade
 * @param payout - Valuation name of the currency, in any unit ("Emerald block" is "Emerald")
 * @returns True when it pays in it and nothing else
 */
function paysIn(trade: Readonly<Pick<Trade, 'resultItem'>>, payout: string): boolean {
    return getPayoutName(trade)?.toLowerCase() === toBaseUnit(payout, 1).name.toLowerCase();
}

/**
 * The trades that take only the item, in stock, and do not just turn it
 * into another form of itself (9 Diamond for a Diamond block is no sale)
 * @param trades - Trades
 * @param key - The item's identity
 * @returns Those trades
 */
function findTaking(trades: readonly Trade[], key: string): readonly Trade[] {
    return trades.filter(trade => trade.stock > 0 && getTakenUnits(trade, key) !== 0 && getSoldStack(trade.resultItem)?.key !== key);
}

/**
 * The currencies the buyers of an item pay in, to choose the payout from:
 * one entry per currency (its block and boxes included), with how many
 * tradable buyers pay in it alone. The item itself and its other forms are
 * never a payout, and neither is goods. Most buyers first; on a tie a core
 * currency before a coin, token or certificate.
 * @param sale - The item, named as a need is
 * @param trades - All trades, or those that take the item (`findItemBuyers`)
 * @param options - Hidden shops, what counts as money, and the core currencies (`getCoreCurrencies()`)
 * @returns The currencies; the first is the default payout
 *
 * @example
 * findPayoutCurrencies({ item: 'Diamond', amount: 0 }, trades, { isCurrency, core }); // [{ name: 'Emerald', buyers: 12, core: true, … }, …]
 */
export function findPayoutCurrencies(sale: Pick<BulkNeed, 'item' | 'stack'>, trades: readonly Trade[], options: BulkPlanOptions & { readonly core?: readonly string[] }): readonly PayoutCurrency[] {
    const { isHidden, isCurrency } = options;
    const key = getSaleKey(sale);
    const core = new Set((options.core ?? []).map(name => toPlainKey(name)));
    const counts = new Map<string, PayoutCurrency>();
    for (const trade of findTaking(trades, key)) {
        const name = isTradable(trade) && !isHidden?.(trade) && getTakenUnits(trade, key) !== 'mixed' && (isCurrency?.(trade.resultItem) ?? true) ? getPayoutName(trade) : undefined;
        if (name === undefined) { continue; }
        const id = name.toLowerCase();
        const known = counts.get(id);
        counts.set(id, known ? { ...known, buyers: known.buyers + 1 } : { name, label: currencyDisplayName(name), buyers: 1, core: core.has(toPlainKey(name)) });
    }
    return [...counts.values()].toSorted((a, b) => b.buyers - a.buyers || Number(b.core) - Number(a.core) || a.label.localeCompare(b.label));
}

/** What makes a trade a buyer */
interface BuyerContext {
    readonly key: string;
    readonly converter: CurrencyConverter;
    readonly pileSizes: ReadonlyMap<string, number>;
    readonly isCurrency: ((item: Readonly<Item>) => boolean) | undefined;
}

/**
 * A trade as a buyer, priced in the reference currency
 * @param trade - Tradable trade that takes only the item
 * @param units - Base units of the item it takes
 * @param context - The item, converter, piles and what counts as money
 * @returns The buyer, or undefined when what it pays has no rate
 */
function toBuyer(trade: Trade, units: number, context: BuyerContext): Buyer | undefined {
    const paid = getItemComponents(trade.resultItem);
    const converted = paid && convertCost(paid, context.converter);
    if (!paid || !converted) { return undefined; }
    return {
        trade, units, paid,
        ...converted,
        ...toPileDraw(trade, context.pileSizes),
        key: getTradeKey(trade),
        currency: context.isCurrency?.(trade.resultItem) ?? true,
    };
}

/**
 * The buyers of an item, best paying per unit first: those that pay money,
 * or all of them when none does
 * @param trades - All trades
 * @param context - The item, converter and what counts as money
 * @returns Buyers and the counts of those left out
 */
function findBuyers(trades: readonly Trade[], context: Omit<BuyerContext, 'pileSizes'>): BuyerSet {
    const priced: Buyer[] = [];
    const unpriced: Trade[] = [];
    let chestFull = 0;
    let mixedCost = 0;
    const taking = findTaking(trades, context.key);
    const full = { ...context, pileSizes: getPileSizes(taking) };
    for (const trade of taking) {
        const units = getTakenUnits(trade, context.key);
        if (units === 'mixed') {
            mixedCost++;
        } else if (isTradable(trade)) {
            const buyer = toBuyer(trade, units, full);
            if (buyer) { priced.push(buyer); } else { unpriced.push(trade); }
        } else {
            chestFull++;
        }
    }
    const paying = priced.filter(buyer => buyer.currency);
    const goodsOnly = paying.length === 0 && priced.length > 0;
    const used = goodsOnly ? priced : paying;
    const { isCurrency } = context;
    // A buyer paying in goods without a rate counts as paying in goods, the reason that matters
    const unpricedGoods = isCurrency && !goodsOnly ? unpriced.filter(trade => !isCurrency(trade.resultItem)).length : 0;
    return {
        chestFull, mixedCost, goodsOnly,
        buyers: used.toSorted(compareBuyers),
        paidInGoods: priced.length - used.length + unpricedGoods,
        unpriced: unpriced.length - unpricedGoods,
    };
}

/**
 * Best paying per unit first; then firm rates before estimates, smaller lots
 * (less left over), more stock and the trade key, so a plan never depends
 * on the order of the shop data
 * @param a - Buyer
 * @param b - Buyer
 * @returns Sort order
 */
function compareBuyers(a: Buyer, b: Buyer): number {
    const payA = a.value / a.units;
    const payB = b.value / b.units;
    if (Math.abs(payA - payB) > VALUE_TOLERANCE * Math.max(payA, payB)) { return payB - payA; }
    return Number(a.estimated) - Number(b.estimated)
        || a.units - b.units
        || b.limit - a.limit
        || a.key.localeCompare(b.key);
}

/**
 * Sell what is offered to the buyers in order, in whole trades within what
 * each shop can still pay
 * @param buyers - Buyers, best paying per unit first
 * @param offered - Base units to sell
 * @returns The lines, and the base units no buyer takes
 */
function fillSale(buyers: readonly Buyer[], offered: number): { readonly lines: readonly BulkSaleLine[]; readonly leftover: number } {
    let piles: Piles = new Map();
    let remaining = offered;
    const lines: BulkSaleLine[] = [];
    for (const buyer of buyers) {
        const purchases = Math.min(getAvailable(buyer, piles), Math.floor(remaining / buyer.units));
        if (purchases <= 0) { continue; }
        piles = drawFrom(piles, buyer, purchases);
        remaining -= purchases * buyer.units;
        lines.push({
            purchases,
            trade: buyer.trade,
            unitsPerPurchase: buyer.units,
            paidPerPurchase: buyer.paid,
            valuePerPurchase: buyer.value,
            estimated: buyer.estimated,
        });
    }
    return { lines, leftover: remaining };
}

/**
 * What sale lines receive, per currency and in the reference currency
 * @param lines - Sale lines
 * @returns Totals per currency (base units), the reference total and whether it is an estimate
 */
function sumPayouts(lines: readonly BulkSaleLine[]): Pick<BulkSalePlan, 'totals' | 'referenceTotal' | 'estimated'> {
    const totals = new Map<string, ItemComponent>();
    let referenceTotal = 0;
    let estimated = false;
    for (const line of lines) {
        for (const component of line.paidPerPurchase) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * line.purchases });
        }
        referenceTotal += line.valuePerPurchase * line.purchases;
        estimated ||= line.estimated;
    }
    return { referenceTotal, estimated, totals: [...totals.values()] };
}

/**
 * Plan selling an amount of an item to the shops that pay the most for it
 * @param sale - The item (a plain one by valuation name, display name or Minecraft id, or an exact `stack`) and how many, in its units
 * @param trades - All trades, or those that take the item (`findItemBuyers`)
 * @param converter - Converter into the reference currency (bulk-rates.ts): the payout currency when there is one, so its amounts stay exact
 * @param options - Trades to leave out, what counts as money, and the payout currency
 * @returns The plan: trades and how often, what is left over, and what it receives
 *
 * @example
 * const plan = planBulkSale({ item: 'Diamond', amount: 128 }, trades, createCurrencyConverter(valuation, 'Emerald'), { isCurrency });
 * plan.lines;    // [{ trade, purchases: 2, unitsPerPurchase: 64, … }]
 * plan.leftover; // 0
 */
export function planBulkSale(sale: BulkNeed, trades: readonly Trade[], converter: CurrencyConverter, options: BulkSaleOptions = {}): BulkSalePlan {
    const { isHidden, isCurrency, payout } = options;
    const usable = trades.filter(trade => !isHidden?.(trade) && (payout === undefined || paysIn(trade, payout)));
    const amount = Number.isFinite(sale.amount) ? Math.max(0, Math.ceil(sale.amount)) : 0;
    // An exact stack counts in stacks of itself; a plain item in base units (a Diamond block is 9 Diamond)
    const base = sale.stack === undefined ? toBaseUnit(toItemKey(sale.item), 1) : { name: sale.item, amount: 1 };
    const offered = amount * base.amount;
    const { buyers, ...skipped } = findBuyers(usable, { key: getSaleKey(sale), converter, isCurrency });
    const { lines, leftover } = fillSale(buyers, offered);
    const lots = buyers.map(buyer => buyer.units);
    return {
        sale, offered, leftover, lines,
        ...skipped,
        smallestLot: lots.length > 0 ? Math.min(...lots) : undefined,
        ...sumPayouts(lines),
        name: base.name.charAt(0).toUpperCase() + base.name.slice(1),
        unitSize: base.amount,
        sold: offered - leftover,
        reference: converter.reference,
    };
}
