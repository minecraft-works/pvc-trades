/**
 * What the bulk buy dialog says about a plan (ADR-041), in as few words as
 * possible: the item as the table names it, each shop's cost, the totals per
 * currency, the footer's summary and what was left out. Pure.
 *
 * @module bulk/bulk-summary
 */

import { currencyDisplayName, formatAmount, getResultTitle } from '../formatting.js';
import { getCostParts } from '../trade-cost.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { ItemComponent } from '../valuation/item-identity.js';
import { getBlockOf, presentAmount } from '../valuation/rate-presentation.js';
import type { BulkItem } from './bulk-item.js';
import type { BulkNeedPlan, BulkPlan, BulkPlanLine } from './bulk-plan.js';

/**
 * A count and its noun, in the plural unless it is one
 * @param count - How many
 * @param noun - Singular noun
 * @returns e.g. "1 shop", "2 shops"
 */
export const plural = (count: number, noun: string): string => `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;

/** The item as the trade table shows it */
export interface BulkItemTitle {
    /** Name, e.g. "Elytra" (never the valuation name's "[mending 1, unbreaking 3]") */
    readonly name: string;
    /** Abbreviated enchantments, e.g. "Mending · Unb III"; undefined without any */
    readonly enchantments: string | undefined;
    /** The enchantments in full, for a tooltip */
    readonly enchantmentsTitle: string | undefined;
}

/**
 * The item's name and enchantments as the table shows them: an exact stack
 * reads like its trades' result, a plain item by its name
 * @param item - The item
 * @param trades - Trades that sell it (`findItemTrades`)
 * @returns Name and abbreviated enchantments
 *
 * @example
 * describeBulkItem(elytra, trades); // { name: 'Elytra', enchantments: 'Mending · Unb III', enchantmentsTitle: 'Enchantments: Mending, Unbreaking III' }
 */
export function describeBulkItem(item: BulkItem, trades: readonly Pick<Trade, 'resultName' | 'resultTypeName' | 'resultLabel' | 'enchantments'>[]): BulkItemTitle {
    const [trade] = item.stack === undefined ? [] : trades;
    if (!trade) { return { name: item.stack === undefined ? item.name : currencyDisplayName(item.name), enchantments: undefined, enchantmentsTitle: undefined }; }
    const enchantments = trade.enchantments ?? [];
    const label = trade.resultLabel ? ` “${trade.resultLabel}”` : '';
    return {
        name: getResultTitle(trade, `${trade.resultName}${label}`),
        enchantments: enchantments.length > 0 ? enchantments.map(enchantment => enchantment.short).join(' · ') : undefined,
        enchantmentsTitle: enchantments.length > 0 ? `Enchantments: ${enchantments.map(enchantment => enchantment.label).join(', ')}` : undefined,
    };
}

/**
 * An amount of base units in units of the need's item (blocks for a need of blocks)
 * @param units - Base units
 * @param need - The need's plan
 * @returns e.g. "128" or "10.1"
 */
export function inNeedUnits(units: number, need: Pick<BulkNeedPlan, 'unitSize'>): string {
    return (units / need.unitSize).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** The lines of a plan at one shop */
export interface ShopLines<Line extends { readonly trade: Trade } = BulkPlanLine> {
    /** The shop's first trade in the plan, for its name, owner and location */
    readonly trade: Trade;
    readonly lines: readonly Line[];
}

const shopKey = (trade: Readonly<Trade>): string => `${trade.x},${trade.y},${trade.z},${trade.world}`;

/**
 * A plan's lines by shop, in the order of each shop's first line: a shop
 * with lots of 1 and of 64 is one row
 * @param lines - Plan lines (buying or selling), best first
 * @returns One entry per shop
 */
export function groupByShop<Line extends { readonly trade: Trade }>(lines: readonly Line[]): readonly ShopLines<Line>[] {
    const shops = new Map<string, { readonly trade: Trade; readonly lines: Line[] }>();
    for (const line of lines) {
        const key = shopKey(line.trade);
        const shop = shops.get(key);
        if (shop) { shop.lines.push(line); } else { shops.set(key, { trade: line.trade, lines: [line] }); }
    }
    return [...shops.values()];
}

/** A shop as a plan row names it */
export interface ShopName {
    readonly name: string;
    /** Muted under the name: the owner, or the coordinates of a shop without one; undefined when the name is the owner */
    readonly detail: string | undefined;
}

type ShopIdentity = Readonly<Pick<Trade, 'shopName' | 'shopOwner' | 'x' | 'y' | 'z'>>;

/**
 * A shop's name and what goes under it: its owner, the coordinates when
 * it has none, nothing when the owner is the only name it has
 * @param trade - One of the shop's trades
 * @returns Name and detail
 */
function nameShop(trade: ShopIdentity): ShopName {
    const location = `${trade.x}, ${trade.y}, ${trade.z}`;
    const shopName = trade.shopName?.trim() ?? '';
    const owner = trade.shopOwner?.trim() ?? '';
    if (shopName === '') { return owner === '' ? { name: location, detail: undefined } : { name: owner, detail: undefined }; }
    return { name: shopName, detail: owner === '' ? location : owner };
}

/**
 * The names of a plan's shops (see {@link nameShop}). A chain with the
 * same name and owner in several places gets its coordinates too, so its
 * rows don't read as one shop twice.
 * @param trades - One trade per shop location
 * @returns Name and detail of each, in order
 *
 * @example
 * nameShops([sellWood]);        // [{ name: 'Sell Wood', detail: '.PlayerOne' }]
 * nameShops([crafter]);         // [{ name: 'Crafter', detail: undefined }]
 * nameShops([toadA, toadB]);    // [{ name: 'Currency conversion', detail: '.PlayerTwo · 56, 3857' }, …]
 */
export function nameShops(trades: readonly ShopIdentity[]): readonly ShopName[] {
    const names = trades.map(trade => nameShop(trade));
    const key = (shop: ShopName): string => `${shop.name}|${shop.detail ?? ''}`;
    const counts = new Map<string, number>();
    for (const shop of names) { counts.set(key(shop), (counts.get(key(shop)) ?? 0) + 1); }
    return names.map((shop, index) => {
        const trade = trades[index];
        if (!trade || (counts.get(key(shop)) ?? 0) < 2) { return shop; }
        const where = `${trade.x}, ${trade.z}`;
        return { name: shop.name, detail: shop.detail === undefined ? where : `${shop.detail} · ${where}` };
    });
}

/** One shop's row, in short */
export interface BulkLineText {
    /** What it costs in all, per currency: "14 Diamond block" */
    readonly cost: string;
    /** Purchases × cost of one ("2 × 7"), or the number of lots at a shop with several trades ("2 lots") */
    readonly each: string;
    /** What it gives, when a purchase is not one of the item (lots): "gets 128"; else undefined */
    readonly gets: string | undefined;
}

/**
 * A shop's row in short: what it costs, the purchases (or its lots), and
 * what they give when a purchase is a lot. One trade's cost reads as the
 * trade names it; several trades' costs are summed per currency.
 * @param shop - The shop's lines
 * @param need - Its need's plan
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Texts
 *
 * @example
 * describeShop({ trade, lines: [twoStacksForSevenDiamondBlocks] }, need, blockConversions); // { cost: '14 Diamond block', each: '2 × 7', gets: 'gets 128' }
 */
export function describeShop(shop: ShopLines, need: Pick<BulkNeedPlan, 'unitSize'>, blockConversions: Readonly<BlockConversions>): BulkLineText {
    const lots = shop.lines.some(({ unitsPerPurchase }) => unitsPerPurchase !== need.unitSize);
    const received = shop.lines.reduce((sum, { purchases, unitsPerPurchase }) => sum + purchases * unitsPerPurchase, 0);
    const gets = lots || shop.lines.length > 1 ? `gets ${inNeedUnits(received, need)}` : undefined;
    const [line, ...others] = shop.lines;
    if (!line || others.length > 0) {
        return { gets, each: `${shop.lines.length} lots`, cost: formatTotals(sumCosts(shop.lines), blockConversions) };
    }
    const parts = getCostParts(line.trade);
    const [only] = parts;
    const price = parts.length === 1 && only ? formatAmount(only.amount) : `(${formatCost(parts)})`;
    return {
        gets,
        each: `${line.purchases} × ${price}`,
        cost: formatCost(parts.map(part => ({ name: part.name, amount: part.amount * line.purchases }))),
    };
}

/**
 * What some plan lines cost in all, per currency in base units
 * @param lines - Plan lines
 * @returns Amount per currency, in the order they first appear
 */
function sumCosts(lines: readonly BulkPlanLine[]): readonly ItemComponent[] {
    const totals = new Map<string, ItemComponent>();
    for (const { costPerPurchase, purchases } of lines) {
        for (const component of costPerPurchase) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * purchases });
        }
    }
    return [...totals.values()];
}

/**
 * Amounts of items as the trades name them
 * @param parts - Amount and name of each
 * @returns e.g. "1 Emerald block + 9 Emerald"
 */
export function formatCost(parts: readonly { readonly amount: number; readonly name: string }[]): string {
    return parts.map(part => `${formatAmount(part.amount)} ${part.name}`).join(' + ');
}

/**
 * Amounts per currency as they are paid: whole blocks, then the rest in the base item
 * @param parts - Amount per currency, in base units
 * @param blockConversions - Block conversions (valuation settings)
 * @returns e.g. "56 Emerald block + 3 Emerald + 1 Diamond"
 *
 * @example
 * formatTotals([{ name: 'Diamond', amount: 63 }], blockConversions); // '7 Diamond block'
 */
export function formatTotals(parts: readonly ItemComponent[], blockConversions: Readonly<BlockConversions>): string {
    return parts.flatMap((part) => {
        const name = currencyDisplayName(part.name);
        const block = getBlockOf(part.name, blockConversions);
        if (!block || part.amount < block.multiplier) { return [`${formatAmount(part.amount)} ${name}`]; }
        const blocks = Math.floor(part.amount / block.multiplier);
        const rest = part.amount - blocks * block.multiplier;
        const inBlocks = `${blocks.toLocaleString('en-US')} ${block.name}`;
        return rest > 0 ? [inBlocks, `${formatAmount(rest)} ${name}`] : [inBlocks];
    }).join(' + ');
}

/** Currencies a total lists one by one; with more, the footer shows it in one currency */
const LISTED_CURRENCIES = 2;

/** A plan's total */
export interface BulkTotalText {
    /** Per currency, "14 Diamond block + 32 Emerald"; in the reference currency when there are many, "≈ 8.4 Netherite ingot" */
    readonly total: string;
    /** For several currencies: "≈ 18 Diamond block in total", or "in 6 currencies" when the total is in one */
    readonly detail: string | undefined;
    /** The total per currency, when it is not the shown total */
    readonly title: string | undefined;
}

/**
 * A plan's total per currency, and in one currency when there are several
 * @param plan - The plan
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Texts; empty when the plan buys nothing
 *
 * @example
 * describePlanTotal(plan, blockConversions); // { total: '14 Diamond block + 32 Emerald', detail: '≈ 18 Diamond block in total', title: undefined }
 */
export function describePlanTotal(
    plan: Pick<BulkPlan, 'totals' | 'referenceTotal' | 'reference' | 'estimated'>,
    blockConversions: Readonly<BlockConversions>
): BulkTotalText {
    const perCurrency = formatTotals(plan.totals, blockConversions);
    if (plan.totals.length < 2) { return { total: perCurrency, detail: undefined, title: undefined }; }
    const shown = presentAmount(plan.referenceTotal, plan.reference, blockConversions);
    const inReference = `${plan.estimated ? '≈ ' : ''}${formatAmount(shown.amount)} ${currencyDisplayName(shown.unit)}`;
    if (plan.totals.length <= LISTED_CURRENCIES) { return { total: perCurrency, detail: `${inReference} in total`, title: undefined }; }
    return { total: inReference, detail: `in ${plan.totals.length} currencies`, title: perCurrency };
}

/**
 * The footer's summary: what the plan gets, from how many shops
 * @param need - The need's plan
 * @param name - The item as the dialog names it
 * @returns e.g. "2 Elytra · 2 shops"; undefined when it buys nothing
 */
export function summarizeNeed(need: Pick<BulkNeedPlan, 'lines' | 'received' | 'unitSize'>, name: string): string | undefined {
    if (need.lines.length === 0) { return undefined; }
    return `${inNeedUnits(need.received, need)} ${name} · ${plural(groupByShop(need.lines).length, 'shop')}`;
}

/**
 * The warning when the shops have less than needed
 * @param need - The need's plan
 * @returns e.g. "Only 3 for sale right now"; undefined when nothing is short or nothing is for sale
 */
export function describeShortfall(need: Pick<BulkNeedPlan, 'lines' | 'received' | 'shortfall' | 'unitSize'>): string | undefined {
    if (need.shortfall <= 0 || need.lines.length === 0) { return undefined; }
    return `Only ${inNeedUnits(need.received, need)} for sale right now`;
}

/** Offers the plan could not use */
export interface SkippedText {
    /** "2 offers skipped" */
    readonly text: string;
    /** Why, for a tooltip: "1 full chest, 1 without an exchange rate" */
    readonly title: string;
}

/**
 * The offers left out: full chests (ADR-038) and costs without an exchange rate
 * @param need - The need's plan
 * @returns Text and reasons; undefined when none was left out
 */
export function describeSkipped(need: Pick<BulkNeedPlan, 'chestFull' | 'unpriced' | 'paidInGoods'>): SkippedText | undefined {
    const count = need.chestFull + need.unpriced + need.paidInGoods;
    if (count === 0) { return undefined; }
    const reasons = [
        ...(need.paidInGoods > 0 ? [`${need.paidInGoods.toLocaleString('en-US')} paid in goods, not currency`] : []),
        ...(need.chestFull > 0 ? [plural(need.chestFull, 'full chest')] : []),
        ...(need.unpriced > 0 ? [`${need.unpriced.toLocaleString('en-US')} without an exchange rate`] : []),
    ];
    return { text: `${plural(count, 'offer')} skipped`, title: `Skipped: ${reasons.join(', ')}` };
}

/**
 * What a screen reader hears after the amount changed
 * @param plan - The plan
 * @param name - The item as the dialog names it
 * @param blockConversions - Block conversions (valuation settings)
 * @returns e.g. "2 Elytra from 2 shops: 14 Diamond block"
 */
export function describeAnnouncement(plan: BulkPlan, name: string, blockConversions: Readonly<BlockConversions>): string {
    const [need] = plan.needs;
    const summary = need && summarizeNeed(need, name);
    if (!need || !summary) { return 'Nothing for sale'; }
    const { total, detail } = describePlanTotal(plan, blockConversions);
    const shortfall = describeShortfall(need);
    return [summary.replace(' · ', ' from '), `: ${total}`, detail ? `, ${detail}` : '', shortfall ? `. ${shortfall}` : ''].join('');
}
