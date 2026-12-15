/**
 * What the bulk dialog says about a sale plan (bulk-sell.ts, ADR-041), in
 * as few words as the purchase plan (bulk-summary.ts): each shop's payout,
 * the footer's summary and total, what no buyer takes and the buyers left
 * out. Pure.
 *
 * @module bulk/bulk-sell-summary
 */

import { formatAmount } from '../formatting.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { describeItemStack } from '../valuation/item-names.js';
import type { BulkSaleLine, BulkSalePlan, PayoutCurrency } from './bulk-sell.js';
import { type BulkLineText, type BulkTotalText, describePlanTotal, formatCost, formatTotals, groupByShop, inNeedUnits, plural, type ShopLines, type SkippedText } from './bulk-summary.js';

/**
 * A shop's row in short: what it pays in all ("+ 14 Diamond block"), the
 * trades ("2 × 7", or "2 lots" at a shop with several trades), and how
 * many of the item they take when a trade is a lot ("takes 128")
 * @param shop - The shop's sale lines
 * @param plan - The sale plan
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Texts: `cost` holds the payout, `gets` what the shop takes
 *
 * @example
 * describeSaleShop({ trade, lines: [twoTimesSevenDiamondBlocksFor64] }, plan, blockConversions); // { cost: '+ 14 Diamond block', each: '2 × 7', gets: 'takes 128' }
 */
export function describeSaleShop(shop: ShopLines<BulkSaleLine>, plan: Pick<BulkSalePlan, 'unitSize'>, blockConversions: Readonly<BlockConversions>): BulkLineText {
    const lots = shop.lines.some(({ unitsPerPurchase }) => unitsPerPurchase !== plan.unitSize);
    const taken = shop.lines.reduce((sum, { purchases, unitsPerPurchase }) => sum + purchases * unitsPerPurchase, 0);
    const gets = lots || shop.lines.length > 1 ? `takes ${inNeedUnits(taken, plan)}` : undefined;
    const [line, ...others] = shop.lines;
    if (!line || others.length > 0) {
        return { gets, each: `${shop.lines.length} lots`, cost: `+ ${formatTotals(sumPayouts(shop.lines), blockConversions)}` };
    }
    const paid = describeItemStack(line.trade.resultItem);
    return {
        gets,
        each: `${line.purchases} × ${formatAmount(paid.amount)}`,
        cost: `+ ${formatCost([{ name: paid.name, amount: paid.amount * line.purchases }])}`,
    };
}

/**
 * What some sale lines receive, per currency in base units
 * @param lines - Sale lines
 * @returns Amount per currency, in the order they first appear
 */
function sumPayouts(lines: readonly BulkSaleLine[]): readonly { readonly name: string; readonly amount: number }[] {
    const totals = new Map<string, { readonly name: string; readonly amount: number }>();
    for (const { paidPerPurchase, purchases } of lines) {
        for (const component of paidPerPurchase) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * purchases });
        }
    }
    return [...totals.values()];
}

/**
 * The currencies the "Get paid in" row shows: all of them when expanded,
 * else the first ones, with the chosen currency always among them (in the
 * last place, when it is further down the list)
 * @param payouts - The currencies, most buyers first
 * @param chosen - Valuation name of the chosen one; undefined for any currency
 * @param shown - How many the collapsed row has room for (at least 1)
 * @param expanded - The full list is shown
 * @returns The currencies to show, in order
 *
 * @example
 * pickShownPayouts([emerald, iron, gold, coin, ticket], 'Inactivity ticket', 3, false); // [emerald, iron, ticket]
 */
export function pickShownPayouts(payouts: readonly PayoutCurrency[], chosen: string | undefined, shown: number, expanded: boolean): readonly PayoutCurrency[] {
    if (expanded || payouts.length <= shown) { return payouts; }
    const top = payouts.slice(0, Math.max(1, shown));
    const picked = payouts.find(payout => payout.name === chosen);
    return !picked || top.includes(picked) ? top : [...top.slice(0, -1), picked];
}

/**
 * What the sale receives: per currency, and in one currency when there are several
 * @param plan - The sale plan
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Texts, the total with a "+"; empty when it sells nothing
 *
 * @example
 * describeSaleTotal(plan, blockConversions); // { total: '+ 14 Diamond block', detail: undefined, title: undefined }
 */
export function describeSaleTotal(
    plan: Pick<BulkSalePlan, 'totals' | 'referenceTotal' | 'reference' | 'estimated'>,
    blockConversions: Readonly<BlockConversions>
): BulkTotalText {
    const total = describePlanTotal(plan, blockConversions);
    return { ...total, total: total.total === '' ? '' : `+ ${total.total}` };
}

/**
 * The footer's summary: what the plan sells, to how many shops
 * @param plan - The sale plan
 * @param name - The item as the dialog names it
 * @returns e.g. "Sell 128 Diamond · 3 shops"; undefined when it sells nothing
 */
export function summarizeSale(plan: Pick<BulkSalePlan, 'lines' | 'sold' | 'unitSize'>, name: string): string | undefined {
    if (plan.lines.length === 0) { return undefined; }
    return `Sell ${inNeedUnits(plan.sold, plan)} ${name} · ${plural(groupByShop(plan.lines).length, 'shop')}`;
}

/**
 * The warning when the buyers take less than offered
 * @param plan - The sale plan
 * @returns e.g. "No buyer for 12 left"; undefined when all of it sells or nothing does
 */
export function describeLeftover(plan: Pick<BulkSalePlan, 'lines' | 'leftover' | 'unitSize'>): string | undefined {
    if (plan.leftover <= 0 || plan.lines.length === 0) { return undefined; }
    return `No buyer for ${inNeedUnits(plan.leftover, plan)} left`;
}

/**
 * Why nothing sells
 * @param plan - The sale plan, selling nothing
 * @param name - The item as the dialog names it
 * @returns e.g. "Nobody is buying Diamond right now", or "Buyers take at least 64 at a time" when every lot is larger than the amount
 */
export function describeNoSale(plan: Pick<BulkSalePlan, 'offered' | 'smallestLot' | 'unitSize'>, name: string): string {
    if (plan.smallestLot === undefined) { return `Nobody is buying ${name} right now.`; }
    return plan.offered > 0 && plan.offered < plan.smallestLot ? `Buyers take at least ${inNeedUnits(plan.smallestLot, plan)} at a time.` : `Nobody is buying ${name} right now.`;
}

/**
 * The buyers left out: wanting another item too, full chests (ADR-038) and
 * payouts without an exchange rate. Trades that pay in goods are not
 * counted: for an item that is money itself (diamonds) they are every shop
 * selling something for it, thousands of them, and no buyer
 * @param plan - The sale plan
 * @returns Text and reasons; undefined when none was left out
 */
export function describeSaleSkipped(plan: Pick<BulkSalePlan, 'chestFull' | 'unpriced' | 'mixedCost'>): SkippedText | undefined {
    const count = plan.mixedCost + plan.chestFull + plan.unpriced;
    if (count === 0) { return undefined; }
    const reasons = [
        ...(plan.mixedCost > 0 ? [`${plan.mixedCost.toLocaleString('en-US')} also want another item`] : []),
        ...(plan.chestFull > 0 ? [plural(plan.chestFull, 'full chest')] : []),
        ...(plan.unpriced > 0 ? [`${plan.unpriced.toLocaleString('en-US')} without an exchange rate`] : []),
    ];
    return { text: `${plural(count, 'offer')} skipped`, title: `Skipped: ${reasons.join(', ')}` };
}

/**
 * What a screen reader hears after the amount changed
 * @param plan - The sale plan
 * @param name - The item as the dialog names it
 * @param blockConversions - Block conversions (valuation settings)
 * @returns e.g. "Sell 128 Diamond to 3 shops for 14 Diamond block. No buyer for 12 left"
 */
export function describeSaleAnnouncement(plan: BulkSalePlan, name: string, blockConversions: Readonly<BlockConversions>): string {
    const summary = summarizeSale(plan, name);
    if (!summary) { return 'Nobody is buying it'; }
    const { total, detail } = describePlanTotal(plan, blockConversions);
    const leftover = describeLeftover(plan);
    return [summary.replace(' · ', ' to '), ` for ${total}`, detail ? `, ${detail}` : '', leftover ? `. ${leftover}` : ''].join('');
}
