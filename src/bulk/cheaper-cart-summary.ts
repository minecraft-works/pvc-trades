/**
 * What the cheaper cart notice says (ADR-041 section 6), in as few words as
 * possible: one line for the whole suggestion ("Save 40 % on 1 item"), and
 * per item its name as the table shows it, the shops and costs now and
 * suggested, a chip with the saving (or why it must change) and the change
 * in stops. Amounts in the reference currency only go in the chip's
 * tooltip: the user may not hold that currency at all. Pure.
 *
 * @module bulk/cheaper-cart-summary
 */

import { currencyDisplayName, formatAmount } from '../formatting.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { ItemComponent } from '../valuation/item-identity.js';
import { getBulkItem } from './bulk-item.js';
import { type BulkItemTitle, describeBulkItem, formatTotals } from './bulk-summary.js';
import type { CartSwap, CheaperCart } from './cheaper-cart.js';

/** Shop names listed per side of a swap before "+N" */
const MAX_SHOP_NAMES = 2;

const plural = (count: number, noun: string): string => `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;

const percentOf = (part: number, whole: number): number => Math.round((part / whole) * 100);

/** Explains "≈" wherever it shows */
const ESTIMATE_NOTE = '≈: an exchange rate behind this is an estimate';

/** The notice's one line */
export interface CheaperCartSummary {
    /** e.g. "Save 40 % on 3 items" or "2 items can't be bought in full" */
    readonly text: string;
    /** Some item cannot be bought in full as the cart is */
    readonly fixes: boolean;
}

/**
 * The notice's line: the saving as a share of what the swapped items cost
 * now, or the items that cannot be bought in full
 * @param swaps - The suggested swaps
 * @returns Text, and whether it is about items that can't be bought
 *
 * @example
 * summarizeCheaperCart([elytraSwap]);       // { text: 'Save ≈ 40 % on 1 item', fixes: false }
 * summarizeCheaperCart([breadFix, carrots]); // { text: "1 item can't be bought in full · 1 cheaper", fixes: true }
 */
export function summarizeCheaperCart(swaps: readonly CartSwap[]): CheaperCartSummary {
    const fixes = swaps.filter(swap => swap.fixes).length;
    const savings = swaps.filter(swap => !swap.fixes);
    if (fixes > 0) {
        const cheaper = savings.length > 0 ? ` · ${savings.length.toLocaleString('en-US')} cheaper` : '';
        return { fixes: true, text: `${plural(fixes, 'item')} can't be bought in full${cheaper}` };
    }
    const saving = savings.reduce((sum, swap) => sum + (swap.saving ?? 0), 0);
    const cost = savings.reduce((sum, swap) => sum + (swap.current.value ?? 0), 0);
    if (cost <= 0) { return { fixes: false, text: `Save on ${plural(savings.length, 'item')}` }; }
    const about = savings.some(swap => swap.current.estimated || swap.suggested.estimated) ? '≈ ' : '';
    return { fixes: false, text: `Save ${about}${String(percentOf(saving, cost))} % on ${plural(savings.length, 'item')}` };
}

/**
 * Whether a rate behind a swap's comparison is an estimate
 * @param swap - The swap
 * @returns True for "≈"
 */
function isEstimated(swap: CartSwap): boolean {
    return swap.current.estimated || swap.suggested.estimated;
}

/**
 * The item of a swap as the trade table shows it, with how many the cart buys
 * @param swap - The swap
 * @param blockConversions - Block conversions (valuation settings)
 * @returns e.g. { name: '1 Elytra', enchantments: 'Mending · Unb III', … }, never "[mending 1, unbreaking 3]"
 */
export function describeSwapItem(swap: Pick<CartSwap, 'current' | 'name' | 'wanted'>, blockConversions: Readonly<BlockConversions>): BulkItemTitle {
    const trades = swap.current.lines.map(line => line.trade);
    const [first] = trades;
    const item = first ? getBulkItem(first, blockConversions) : undefined;
    const title = describeBulkItem(item ?? { name: swap.name, type: '' }, trades);
    return { ...title, name: `${swap.wanted.toLocaleString('en-US')} ${title.name}` };
}

/** One side of a swap: where and for how much */
export interface SwapSide {
    /** Shop names, e.g. "Carrot farm 1, Carrot farm 2 +1" */
    readonly shops: string;
    /** Cost per currency as it is paid, e.g. "7 Diamond block" */
    readonly cost: string;
}

/**
 * A shop by its name, or its owner when it has none
 * @param shopName - The shop's name
 * @param shopOwner - Its owner
 * @returns Name
 */
function shopLabel(shopName: string | undefined, shopOwner: string | undefined): string {
    const name = shopName?.trim() ?? '';
    if (name !== '') { return name; }
    const owner = shopOwner?.trim() ?? '';
    return owner === '' ? 'Shop' : owner;
}

/**
 * The shops of some trades, by shop name or owner
 * @param trades - Trades
 * @returns e.g. "Carrot farm 1, Carrot farm 2 +1"
 */
function shopNames(trades: readonly Pick<Trade, 'shopName' | 'shopOwner'>[]): string {
    const names = [...new Set(trades.map(trade => shopLabel(trade.shopName, trade.shopOwner)))];
    const listed = names.slice(0, MAX_SHOP_NAMES).join(', ');
    const more = names.length - MAX_SHOP_NAMES;
    return more > 0 ? `${listed} +${String(more)}` : listed;
}

/**
 * The shops and cost of a side of a swap
 * @param side - Its trades and cost totals
 * @param side.trades - The trades
 * @param side.totals - What they cost per currency, in base units
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Texts
 *
 * @example
 * describeSwapSide({ trades: [enchant], totals: [{ name: 'Diamond', amount: 63 }] }, blockConversions); // { shops: 'enchant', cost: '7 Diamond block' }
 */
export function describeSwapSide(
    side: { readonly trades: readonly Pick<Trade, 'shopName' | 'shopOwner'>[]; readonly totals: readonly ItemComponent[] },
    blockConversions: Readonly<BlockConversions>
): SwapSide {
    return { shops: shopNames(side.trades), cost: formatTotals(side.totals, blockConversions) };
}

/** The chip next to the suggested cost */
export interface SwapChip {
    /** "saving": cheaper; "fix": the cart's lines can't be bought in full */
    readonly kind: 'fix' | 'saving';
    /** e.g. "−40 %", "≈ −40 %" or "can't buy in full" */
    readonly text: string;
    /** The tooltip: the amount in the reference currency, and what "≈" means */
    readonly title: string;
}

/**
 * A value in the reference currency, in its base unit
 * @param value - Amount
 * @param reference - Reference currency
 * @param estimated - Whether a rate is an estimate
 * @returns e.g. "≈ 13 Inactivity ticket"
 */
function formatValue(value: number, reference: string, estimated: boolean): string {
    return `${estimated ? '≈ ' : ''}${formatAmount(value)} ${currencyDisplayName(reference)}`;
}

/**
 * The tooltip of a fix: why the lines must change, and what the change costs
 * @param swap - The swap
 * @param reference - Reference currency
 * @returns Text
 */
function fixTitle(swap: CartSwap, reference: string): string {
    const why = `${plural(swap.current.unavailable, 'trade')} sold out, chest full or gone`;
    const short = swap.suggested.shortfall > 0 ? `. Still ${swap.suggested.shortfall.toLocaleString('en-US')} short` : '';
    if (swap.saving === undefined || Math.round(swap.saving) === 0) { return `${why}${short}`; }
    const estimated = isEstimated(swap);
    const difference = `${formatValue(Math.abs(swap.saving), reference, estimated)} ${swap.saving < 0 ? 'more' : 'less'}`;
    const note = estimated ? ` (${ESTIMATE_NOTE})` : '';
    return `${why}${short}. The suggestion costs ${difference}${note}`;
}

/**
 * The chip of a swap: the saving in per cent of what the item costs now, or
 * that it can't be bought in full as it is
 * @param swap - The swap
 * @param reference - Reference currency, for the tooltip
 * @returns Chip
 *
 * @example
 * describeSwapChip(elytraSwap, 'Inactivity ticket'); // { kind: 'saving', text: '≈ −40 %', title: 'Saves ≈ 13 Inactivity ticket (≈: …)' }
 */
export function describeSwapChip(swap: CartSwap, reference: string): SwapChip {
    if (swap.fixes || swap.saving === undefined || swap.current.value === undefined || swap.current.value <= 0) {
        return { kind: 'fix', text: "can't buy in full", title: fixTitle(swap, reference) };
    }
    const estimated = isEstimated(swap);
    const note = estimated ? ` (${ESTIMATE_NOTE})` : '';
    return {
        kind: 'saving',
        text: `${estimated ? '≈ ' : ''}−${String(percentOf(swap.saving, swap.current.value))} %`,
        title: `Saves ${formatValue(swap.saving, reference, estimated)}${note}`,
    };
}

/**
 * How a swap changes the cart's stops
 * @param change - Stops after minus before
 * @returns e.g. "+1 stop" or "−2 stops"; undefined for no change
 */
export function describeStopChange(change: number): string | undefined {
    if (change === 0) { return undefined; }
    return `${change > 0 ? '+' : '−'}${plural(Math.abs(change), 'stop')}`;
}

/**
 * The label of the button that makes all swaps
 * @param count - Swaps
 * @returns "Swap 1 item" or "Swap all 3 items"
 */
export function swapAllLabel(count: number): string {
    return count === 1 ? 'Swap 1 item' : `Swap all ${plural(count, 'item')}`;
}

/**
 * What a suggestion is: the swaps' items and the trades and purchases they
 * suggest. A suggestion the user hid stays hidden while this stays the same.
 * @param cheaper - The cheaper cart
 * @returns Key
 */
export function getSuggestionKey(cheaper: Pick<CheaperCart, 'swaps'>): string {
    return cheaper.swaps.map(swap => `${swap.name}=${swap.suggested.lines.map(line => [getTradeKey(line.trade), line.purchases].join('*')).join(',')}`).join('\n');
}
