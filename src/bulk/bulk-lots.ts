/**
 * What the bulk buy and sell planners share (ADR-041): the item a need or
 * sale names and its amount in base units, a trade as a lot (what one trade
 * moves, priced in the reference currency and drawn from the shop's pile,
 * bulk-piles.ts), the order of lots that pay or cost the same, the choice of
 * lots paid in money over goods, and the totals of a plan. Pure.
 *
 * @module bulk/bulk-lots
 */

import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { type ItemComponent, toBaseUnit } from '../valuation/item-identity.js';
import { toItemKey, toPlainKey } from './bulk-item.js';
import type { PileDraw } from './bulk-piles.js';

/** Relative difference below which two prices count as equal */
const PRICE_TOLERANCE = 1e-9;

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

/** Something to buy (or, for a sale, to sell) */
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

/** A need's item and amount, in the base units trades are counted in */
export interface MeasuredNeed {
    /** Valuation name in base units, capitalised: "Diamond" for a need of Diamond blocks */
    readonly name: string;
    /** Base units in one unit of the need's item (9 for a Diamond block) */
    readonly unitSize: number;
    /** Base units of the whole need: its amount, rounded up to whole units (0 when not a number) */
    readonly units: number;
}

/** A trade a plan can use, priced in the reference currency, with what it takes from the shop's pile */
export interface BulkLot extends PileDraw {
    readonly trade: Trade;
    /** The trade's key, for an order that never depends on the order of the shop data */
    readonly key: string;
    /** Base units of the item one trade moves */
    readonly units: number;
    /** What one trade costs or pays in the reference currency */
    readonly value: number;
    /** The conversion into the reference currency is an estimate ("≈") */
    readonly estimated: boolean;
}

/** The lots to plan with, and how many were left out */
export interface LotChoice<T extends BulkLot> {
    /** Lots to plan with (not yet sorted) */
    readonly lots: readonly T[];
    /** Left out because they are paid in goods, not money */
    readonly paidInGoods: number;
    /** Left out because their price has no rate into the reference currency */
    readonly unpriced: number;
    /** No lot is paid in money, so the plan uses the ones paid in goods */
    readonly goodsOnly: boolean;
}

/** A line of a plan: a trade made a number of times */
interface PlannedLine {
    readonly purchases: number;
    readonly valuePerPurchase: number;
    readonly estimated: boolean;
}

/**
 * The identity a need or sale matches: its exact stack, or the plain item it names
 * @param need - The need
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Key as `getSoldStack` gives it
 */
export function getNeedKey(need: Pick<BulkNeed, 'item' | 'stack'>, blockConversions: Readonly<BlockConversions>): string {
    return need.stack ?? toPlainKey(need.item, blockConversions);
}

/**
 * A need in base units: an exact stack counts in stacks of itself, a plain
 * item in base units (a Diamond block is 9 Diamond, ADR-019)
 * @param need - The need
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Its name, unit size and size in base units
 */
export function measureNeed(need: BulkNeed, blockConversions: Readonly<BlockConversions>): MeasuredNeed {
    const amount = Number.isFinite(need.amount) ? Math.max(0, Math.ceil(need.amount)) : 0;
    const base = need.stack === undefined ? toBaseUnit(toItemKey(need.item), 1, blockConversions) : { name: need.item, amount: 1 };
    return { name: base.name.charAt(0).toUpperCase() + base.name.slice(1), unitSize: base.amount, units: amount * base.amount };
}

/**
 * Whether two prices are the same, give or take rounding
 * @param a - A price
 * @param b - Another
 * @returns True when they differ by less than a billionth
 */
export function nearlyEqual(a: number, b: number): boolean {
    return Math.abs(a - b) <= PRICE_TOLERANCE * Math.max(Math.abs(a), Math.abs(b));
}

/**
 * The order of lots at the same price per unit: firm rates before
 * estimates, smaller lots (less overshoot or leftover), more stock, then
 * the trade key, so a plan never depends on the order of the shop data
 * @param a - Lot
 * @param b - Lot
 * @returns Sort order
 */
export function compareLotTies(a: BulkLot, b: BulkLot): number {
    return Number(a.estimated) - Number(b.estimated)
        || a.units - b.units
        || b.limit - a.limit
        || a.key.localeCompare(b.key);
}

/**
 * The lots paid in money; all of them when none is, so an item only traded
 * for goods still gets a plan. A trade without a rate that is paid in goods
 * counts as paid in goods, the reason that matters.
 * @param priced - Lots with a rate into the reference currency
 * @param unpriced - Trades without one
 * @param paysMoney - Whether a trade is paid in money; without it every trade is
 * @returns The lots to plan with, and the counts of those left out
 */
export function preferMoney<T extends BulkLot>(priced: readonly T[], unpriced: readonly Trade[], paysMoney: ((trade: Readonly<Trade>) => boolean) | undefined): LotChoice<T> {
    const paying = paysMoney ? priced.filter(lot => paysMoney(lot.trade)) : priced;
    const goodsOnly = paying.length === 0 && priced.length > 0;
    const lots = goodsOnly ? priced : paying;
    const unpricedGoods = paysMoney && !goodsOnly ? unpriced.filter(trade => !paysMoney(trade)).length : 0;
    return { lots, goodsOnly, paidInGoods: priced.length - lots.length + unpricedGoods, unpriced: unpriced.length - unpricedGoods };
}

/**
 * What a plan's lines cost or receive, per currency and in the reference currency
 * @param lines - Lines of a plan
 * @param componentsOf - What one trade of a line costs or pays, per currency in base units
 * @returns Totals per currency (base units), the reference total and whether it is an estimate
 */
export function sumLines<T extends PlannedLine>(lines: readonly T[], componentsOf: (line: T) => readonly ItemComponent[]): { readonly totals: readonly ItemComponent[]; readonly referenceTotal: number; readonly estimated: boolean } {
    const totals = new Map<string, ItemComponent>();
    let referenceTotal = 0;
    let estimated = false;
    for (const line of lines) {
        for (const component of componentsOf(line)) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * line.purchases });
        }
        referenceTotal += line.valuePerPurchase * line.purchases;
        estimated ||= line.estimated;
    }
    return { referenceTotal, estimated, totals: [...totals.values()] };
}
