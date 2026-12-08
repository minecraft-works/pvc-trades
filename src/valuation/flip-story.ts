/**
 * Flip Story
 *
 * A flip told as one trip (ADR-044): buy this many at one shop for a total,
 * sell them at another for a total, keep the difference. Money is counted in
 * one unit per card: the block of the currency when every total is a whole
 * number of blocks ("7 → 12 Diamond block"), otherwise the base item, so the
 * player never converts Diamond into Diamond block in their head.
 *
 * @module valuation/flip-story
 */

import { currencyDisplayName, getResultTitle } from '../formatting.js';
import { getCostParts } from '../trade-cost.js';
import type { Trade } from '../types.js';
import type { Flip, FlipLeg } from './flips.js';
import { getBlockOf } from './rate-presentation.js';

/** An amount and the unit it is counted in, as shown */
export interface FlipAmount {
    readonly amount: number;
    readonly unit: string;
}

/** One shop visit of the trip */
export interface FlipStep {
    /** e.g. "Buy 1,728 Emerald block", "Sell them" */
    readonly action: string;
    /** Items handed over or received in this visit, in the unit the shop trades */
    readonly qty: FlipAmount;
    /** Shop name (owner or coordinates without one) */
    readonly shop: string;
    /** Shop with its owner, for a tooltip */
    readonly shopTitle: string;
    /** The shop's own lot and how often it is used, e.g. "108 × 16 Emerald block for 1 Diamond" */
    readonly detail: string;
}

/** A flip as one trip with totals */
export interface FlipStory {
    /** Item bought and sold again, as the shop lists it */
    readonly item: string;
    /** Step 1, with the total paid */
    readonly buy: FlipStep & { readonly pay: FlipAmount };
    /** Step 2, with the total received */
    readonly sell: FlipStep & { readonly get: FlipAmount };
    /** Bought items that cannot be sold because the sell trade takes whole lots */
    readonly leftover: FlipAmount | undefined;
    readonly profit: FlipAmount & {
        /** Price difference per item, e.g. 71 for +71% */
        readonly percent: number;
        /** Paid and paid out in different currencies: the profit is an exchange-rate estimate (≈) */
        readonly estimated: boolean;
    };
    /** Why the profit is an estimate, only when it is one */
    readonly note: string | undefined;
}

/** Tolerance for float noise when checking whole numbers of blocks */
const WHOLE_EPSILON = 1e-9;

function isWhole(value: number): boolean {
    return Math.abs(value - Math.round(value)) < WHOLE_EPSILON;
}

/**
 * Format a count as the card shows it: thousands separated, up to two decimals
 * @param value - Count
 * @returns e.g. "1,728"
 */
function formatFlipCount(value: number): string {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * Format an amount with its unit
 * @param amount - Amount and unit
 * @returns e.g. "12 Diamond block"
 */
export function formatFlipAmount(amount: FlipAmount): string {
    return `${formatFlipCount(amount.amount)} ${amount.unit}`;
}

/**
 * The unit to count amounts of one currency in: its block when every amount
 * is a whole number of blocks, otherwise the base item
 * @param currency - Currency (valuation name, base unit)
 * @param amounts - Amounts in base units
 * @returns Converts a base-unit amount into the chosen unit
 */
function oneUnit(currency: string, amounts: readonly number[]): (amount: number) => FlipAmount {
    const block = getBlockOf(currency);
    if (block && amounts.every(amount => isWhole(amount / block.multiplier))) {
        return amount => ({ amount: Math.round(amount / block.multiplier), unit: block.name });
    }
    const unit = currencyDisplayName(currency);
    return amount => ({ amount, unit });
}

function shopOf(trade: Readonly<Trade>): { readonly shop: string; readonly shopTitle: string } {
    const shop = trade.shopName ?? trade.shopOwner ?? `${String(trade.x)}, ${String(trade.z)}`;
    return { shop, shopTitle: trade.shopOwner && trade.shopName ? `${shop} by ${trade.shopOwner}` : shop };
}

/**
 * What a leg's shop lists: the items and the money of one use
 * @param leg - Shop visit
 * @param side - Buy: the shop gives the item; sell: it gives the money
 * @returns Items and money of one use, as the shop lists them
 */
function listedLot(leg: FlipLeg, side: 'buy' | 'sell'): { readonly items: FlipAmount; readonly money: FlipAmount } {
    const { trade } = leg;
    const cost = getCostParts(trade)[0] ?? { amount: trade.item1.amount, name: trade.costName };
    const result = { amount: trade.resultAmount, unit: getResultTitle(trade) };
    const paid = { amount: cost.amount, unit: cost.name };
    return side === 'buy' ? { items: result, money: paid } : { items: paid, money: result };
}

function lotDetail(leg: FlipLeg, side: 'buy' | 'sell'): string {
    const { items, money } = listedLot(leg, side);
    return `${formatFlipCount(leg.uses)} × ${formatFlipAmount(items)} for ${formatFlipAmount(money)}`;
}

/**
 * Bought items the sell leg does not take (it takes whole lots)
 * @param flip - Flip
 * @param buyItems - What the trip buys, for the unit
 * @returns The leftover in the unit it was bought in when whole, else in base units; undefined without one
 */
function getLeftover(flip: Flip, buyItems: FlipAmount): FlipAmount | undefined {
    const extra = flip.buy.uses * flip.buy.itemAmount - flip.sell.uses * flip.sell.itemAmount;
    if (extra <= WHOLE_EPSILON) { return undefined; }
    const perShownItem = flip.buy.itemAmount / flip.buy.trade.resultAmount;
    const inBuyUnit = extra / perShownItem;
    return isWhole(inBuyUnit) ? { amount: Math.round(inBuyUnit), unit: buyItems.unit } : { amount: extra, unit: flip.item };
}

function getMoney(flip: Flip): { readonly pay: FlipAmount; readonly get: FlipAmount; readonly profit: FlipAmount; readonly estimated: boolean } {
    const paid = flip.buy.uses * flip.buy.currencyAmount;
    const received = flip.sell.uses * flip.sell.currencyAmount;
    const same = flip.buy.currency.toLowerCase() === flip.sell.currency.toLowerCase()
        && flip.buy.currency.toLowerCase() === flip.currency.toLowerCase();
    if (same) {
        const shown = oneUnit(flip.currency, [paid, received, flip.profit]);
        return { pay: shown(paid), get: shown(received), profit: shown(flip.profit), estimated: false };
    }
    return {
        pay: oneUnit(flip.buy.currency, [paid])(paid),
        get: oneUnit(flip.sell.currency, [received])(received),
        profit: oneUnit(flip.currency, [flip.profit])(flip.profit),
        estimated: true,
    };
}

/**
 * Tell a flip as one trip: what to buy where and for how much in total, where
 * to sell it for how much, and the profit, all money in one unit (the
 * currency's block when every total is a whole number of blocks, else its base
 * item). A flip paid and paid out in different currencies keeps each side in
 * its own currency and marks the profit as an estimate.
 *
 * @param flip - Flip from findFlips
 * @returns The story the Flips card and the flip alert show
 *
 * @example
 * // ORES sells 1,728 Emerald block for 7 Diamond block; Money Talks pays 1 Diamond for 16 Emerald block
 * describeFlip(flip);
 * // buy:  { action: 'Buy 1,728 Emerald block', pay: { amount: 7, unit: 'Diamond block' } }
 * // sell: { action: 'Sell them', get: { amount: 12, unit: 'Diamond block' } }
 * // profit: { amount: 5, unit: 'Diamond block', percent: 71, estimated: false }
 */
export function describeFlip(flip: Flip): FlipStory {
    const buyLot = listedLot(flip.buy, 'buy');
    const sellLot = listedLot(flip.sell, 'sell');
    const buyQty = { amount: flip.buy.uses * buyLot.items.amount, unit: buyLot.items.unit };
    const sellQty = { amount: flip.sell.uses * sellLot.items.amount, unit: sellLot.items.unit };
    const leftover = getLeftover(flip, buyQty);
    const sellsAll = leftover === undefined && sellQty.unit.toLowerCase() === buyQty.unit.toLowerCase() && sellQty.amount === buyQty.amount;
    const money = getMoney(flip);
    return {
        leftover,
        item: getResultTitle(flip.buy.trade),
        buy: { action: `Buy ${formatFlipAmount(buyQty)}`, qty: buyQty, ...shopOf(flip.buy.trade), pay: money.pay, detail: lotDetail(flip.buy, 'buy') },
        sell: { action: sellsAll ? 'Sell them' : `Sell ${formatFlipAmount(sellQty)}`, qty: sellQty, ...shopOf(flip.sell.trade), get: money.get, detail: lotDetail(flip.sell, 'sell') },
        profit: { ...money.profit, percent: Math.round(flip.margin * 100), estimated: money.estimated },
        note: money.estimated
            ? `Paid in ${currencyDisplayName(flip.buy.currency)}, paid out in ${currencyDisplayName(flip.sell.currency)}: the profit is ≈, at the exchange rate`
            : undefined,
    };
}

/**
 * A flip's profit per trip, in the unit its card counts money in
 * @param story - The flip's story
 * @returns e.g. '+5 Diamond block', or '≈ +5 Diamond block' for an estimate
 */
export function formatFlipProfit(story: Pick<FlipStory, 'profit'>): string {
    return `${story.profit.estimated ? '≈ ' : ''}+${formatFlipAmount(story.profit)}`;
}
