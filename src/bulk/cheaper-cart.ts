/**
 * Cheaper cart (ADR-041 section 6): the trades a user put in the cart one by
 * one, compared with the cheapest way to get the same items. Pure.
 *
 * The cart becomes a list of needs: per item the amount its lines receive.
 * A plain item counts in base units (a Diamond block line counts 9
 * Diamond); anything with a seller's name, lore or an enchantment is a need
 * of that exact stack (bulk-item.ts `getSoldStack`), so a dirt named
 * "Diamond" or a plain sword never replaces a diamond or a sword with lore.
 * The bulk buy planner (bulk-plan.ts) plans them all at once, sharing the
 * shops' piles, and each item's plan is compared with what its cart lines
 * cost, both in one reference currency (bulk-rates.ts). An item's lines are
 * swapped for its plan when the plan is clearly cheaper and gets as much, or
 * when some lines cannot be made in full any more (sold out, chest full,
 * gone from the shop) and the plan gets more.
 *
 * @module bulk/cheaper-cart
 */

import type { CartItem } from '../cart/cart-item.js';
import { isTradable } from '../library.js';
import { isAdminShop } from '../search/shop-filter.js';
import { getTradeKey } from '../trade-key.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { ItemComponent } from '../valuation/item-identity.js';
import { BASE_CURRENCY } from '../valuation/valuation-model.js';
import { getSoldStack } from './bulk-item.js';
import type { BulkNeed } from './bulk-lots.js';
import { type BulkNeedPlan, type BulkPlanLine, findTradesSelling, planBulkPurchase } from './bulk-plan.js';
import { convertCost, createCurrencyConverter, type CurrencyConverter, getCostComponents, isPaidInCurrency, rankReferenceCurrencies, type RateSource } from './bulk-rates.js';

/** When a cheaper plan is worth suggesting */
const CHEAPER_CART = {
    /** Smallest saving, as a share of what the item's cart lines cost */
    MIN_SAVING_SHARE: 0.05,
    /** Smallest saving in the reference currency: less than one item of it saves nothing at the counter */
    MIN_SAVING: 1,
} as const;

/** An item the cart buys */
export interface CartNeed extends BulkNeed {
    /** The cart lines that buy it (quantity above 0), in cart order */
    readonly lines: readonly CartItem[];
}

/** What some trades cost */
export interface CostSummary {
    /** Per currency, in base units */
    readonly totals: readonly ItemComponent[];
    /** In the reference currency; undefined when a cost has no rate */
    readonly value: number | undefined;
    /** Some rate is an estimate ("≈") */
    readonly estimated: boolean;
}

/** An item's cart lines and the plan that would replace them */
export interface CartSwap {
    /** Valuation name of the item, in base units */
    readonly name: string;
    /** Base units the cart lines receive */
    readonly wanted: number;
    readonly current: CostSummary & {
        readonly lines: readonly CartItem[];
        /** Lines that cannot be made in full now: sold out, chest full, gone, or less stock than the quantity */
        readonly unavailable: number;
        /** Base units those lines cannot deliver now */
        readonly shortfall: number;
    };
    readonly suggested: CostSummary & {
        readonly lines: readonly BulkPlanLine[];
        readonly received: number;
        readonly shortfall: number;
    };
    /** `current.value − suggested.value`; undefined when the cart lines' cost has no rate */
    readonly saving: number | undefined;
    /** The swap replaces lines that cannot be made in full and gets more */
    readonly fixes: boolean;
    /** Change in the cart's stops (shops to visit) when only this swap is made */
    readonly stopChange: number;
}

/** A cheaper (or buyable) cart for the same items */
export interface CheaperCart {
    /** Reference currency in base units */
    readonly reference: string;
    readonly swaps: readonly CartSwap[];
    /** What all swaps together save in the reference currency (below 0 when fixing costs more) */
    readonly saving: number;
    /** That saving as a share of what the cart costs */
    readonly savingShare: number;
    /** Some value behind the saving is an estimate */
    readonly estimated: boolean;
    /** Cart lines the swaps replace because they cannot be made in full */
    readonly unavailable: number;
    /** The cart's stops before and after all swaps */
    readonly stops: { readonly before: number; readonly after: number };
}

/** What the comparison reads */
export interface CheaperCartInput {
    /** The cart */
    readonly items: readonly CartItem[];
    /** All current trades */
    readonly trades: readonly Trade[];
    /** The current trade with a trade key (stock and chest of now), undefined when it is gone */
    readonly getTrade: (key: string) => Trade | undefined;
    /** Exchange rates of the current shop data */
    readonly rates: RateSource;
    /** Block conversions (valuation settings): items are compared in base units */
    readonly blockConversions: Readonly<BlockConversions>;
    /** Trades never to suggest, e.g. of shops the user hid */
    readonly isExcluded?: ((trade: Trade) => boolean) | undefined;
    /**
     * What counts as money in a cost (`createCurrencyTest`), as in the bulk
     * buy planner: suggestions only use offers paid in money, unless no
     * offer of the item is. Without it every offer counts.
     */
    readonly isCurrency?: ((item: Readonly<Item>) => boolean) | undefined;
}

/**
 * Turn a cart into needs: per item, the units its lines receive (quantity ×
 * units per purchase). A plain item counts in base units, with its block
 * and unnamed shulker boxes of it; any other stack (a seller's name, lore,
 * enchantments) is a need of that exact stack, so only the same stack can
 * replace it. Lines that give a mix (a shulker box of several items) or an
 * item without a name are left out, and so are lines of quantity 0. Given
 * what counts as money, so are sales: lines that hand over goods for money
 * (a bulk sale, bulk-sell.ts), whose money is what the user gets paid, not
 * something to buy for less.
 * @param items - The cart
 * @param blockConversions - Block conversions (valuation settings)
 * @param isCurrency - What counts as money (`createCurrencyTest`); without it no line is a sale
 * @returns One need per item, in the order the items first appear
 *
 * @example
 * getCartNeeds([{ trade: diamondBlockForEmeralds, quantity: 2 }], blockConversions); // [{ item: 'Diamond', amount: 18, lines: [...] }]
 */
export function getCartNeeds(
    items: readonly CartItem[],
    blockConversions: Readonly<BlockConversions>,
    isCurrency?: (item: Readonly<Item>) => boolean
): readonly CartNeed[] {
    const needs = new Map<string, { item: string; amount: number; stack: string | undefined; lines: CartItem[] }>();
    for (const line of items) {
        const sale = isCurrency !== undefined && isCurrency(line.trade.resultItem) && !isPaidInCurrency(line.trade, isCurrency);
        const sold = line.quantity > 0 && !sale ? getSoldStack(line.trade.resultItem, blockConversions) : undefined;
        if (!sold) { continue; }
        const need = needs.get(sold.key) ?? { item: sold.name, amount: 0, stack: sold.stack, lines: [] };
        need.amount += line.quantity * sold.units;
        need.lines.push(line);
        needs.set(sold.key, need);
    }
    return [...needs.values()];
}

/**
 * How the cart needs count an item stack, to see one line's item in another
 * @param item - Item stack, or none
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Its need key, or nothing when it cannot be told apart
 */
function stackKeys(item: Readonly<Item> | undefined, blockConversions: Readonly<BlockConversions>): readonly string[] {
    const key = item ? getSoldStack(item, blockConversions)?.key : undefined;
    return key === undefined ? [] : [key];
}

/**
 * The lines the cheaper cart may replace: the purchases. A line that passes
 * its item on to another line, or pays with an item another line gives, is a
 * step of a sequence (a flip or trade chain, ADR-047): what it gives is only
 * there to pay the next step, so buying it elsewhere saves nothing and breaks
 * the sequence. Items are compared as the cart needs count them.
 * @param items - The cart
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The lines that are no step of a sequence
 *
 * @example
 * // Buy iron for emeralds, sell it for more emeralds: neither line is a purchase
 * getPurchaseLines([buyIron, sellIron], blockConversions); // []
 */
export function getPurchaseLines(items: readonly CartItem[], blockConversions: Readonly<BlockConversions>): readonly CartItem[] {
    const flows = items.filter(line => line.quantity > 0).map(line => ({
        line,
        gives: stackKeys(line.trade.resultItem, blockConversions),
        takes: [...stackKeys(line.trade.item1, blockConversions), ...stackKeys(line.trade.item2, blockConversions)],
    }));
    return items.filter((line) => {
        const own = flows.find(flow => flow.line === line);
        if (!own) { return true; }
        return !flows.some(other => other !== own
            && (own.gives.some(key => other.takes.includes(key)) || own.takes.some(key => other.gives.includes(key))));
    });
}

/**
 * The cart's stops: the shops with a line of quantity above 0
 * @param items - The cart
 * @returns Number of distinct shop locations
 */
export function countStops(items: readonly CartItem[]): number {
    return new Set(items.filter(item => item.quantity > 0).map(({ trade }) => `${trade.x},${trade.y},${trade.z},${trade.world}`)).size;
}

/**
 * Purchases a cart line can make now
 * @param line - Cart line
 * @param getTrade - Current trade by key
 * @returns Purchases within the current stock; 0 when sold out, the chest is full or the trade is gone
 */
function purchasesNow(line: Readonly<CartItem>, getTrade: CheaperCartInput['getTrade']): number {
    const live = getTrade(getTradeKey(line.trade));
    if (!live || !isTradable(live)) { return 0; }
    return isAdminShop(live) ? line.quantity : Math.min(line.quantity, live.stock);
}

/**
 * Totals per currency of costs paid some number of times
 * @param costs - Each cost per currency, and how often it is paid
 * @returns Totals per currency, in order of first appearance
 */
function sumCosts(costs: readonly (readonly [readonly ItemComponent[], number])[]): readonly ItemComponent[] {
    const totals = new Map<string, ItemComponent>();
    for (const [cost, times] of costs) {
        for (const component of cost) {
            const key = component.name.toLowerCase();
            totals.set(key, { name: component.name, amount: (totals.get(key)?.amount ?? 0) + component.amount * times });
        }
    }
    return [...totals.values()];
}

/**
 * What cart lines cost
 * @param lines - Cart lines
 * @param converter - Converter into the reference currency
 * @returns Totals, value and whether it is an estimate
 */
function costOfLines(lines: readonly CartItem[], converter: CurrencyConverter): CostSummary {
    const costs: (readonly [readonly ItemComponent[], number])[] = [];
    let value: number | undefined = 0;
    let estimated = false;
    for (const { trade, quantity } of lines) {
        const cost = getCostComponents(trade, converter.blockConversions);
        const converted = cost && convertCost(cost, converter);
        if (cost) { costs.push([cost, quantity]); }
        value = converted && value !== undefined ? value + converted.value * quantity : undefined;
        estimated ||= converted?.estimated ?? false;
    }
    return { value, estimated, totals: sumCosts(costs) };
}

/**
 * What plan lines cost
 * @param lines - Plan lines
 * @returns Totals, value and whether it is an estimate
 */
function costOfPlan(lines: readonly BulkPlanLine[]): CostSummary & { readonly value: number } {
    return {
        totals: sumCosts(lines.map(line => [line.costPerPurchase, line.purchases] as const)),
        value: lines.reduce((sum, line) => sum + line.valuePerPurchase * line.purchases, 0),
        estimated: lines.some(line => line.estimated),
    };
}

/**
 * Whether a swap is worth suggesting: it fixes lines that cannot be made, or
 * it gets as much as the lines (all of it) for clearly less
 * @param swap - The swap
 * @returns True to suggest it
 */
function isWorthIt(swap: CartSwap): boolean {
    if (swap.fixes) { return true; }
    const { current, saving } = swap;
    if (current.shortfall > 0 || swap.suggested.shortfall > 0 || saving === undefined || current.value === undefined) { return false; }
    return saving >= CHEAPER_CART.MIN_SAVING && saving >= CHEAPER_CART.MIN_SAVING_SHARE * current.value;
}

/**
 * Replace the cart lines of some items with their plans. A plan's trades
 * take the place of the item's first line, in plan order, with their
 * purchases as quantities; the other lines keep their order and their place
 * in the route order (ADR-047). Returns new
 * cart items: the input stays as it is, so it can restore the cart (Undo).
 * @param items - The cart
 * @param swaps - Swaps to make
 * @returns The new cart
 *
 * @example
 * cartStore.replaceAll(applySwaps(cartStore.items, cheaper.swaps));
 */
export function applySwaps(items: readonly CartItem[], swaps: readonly CartSwap[]): readonly CartItem[] {
    let cart: readonly CartItem[] = items.map(item => ({ ...item }));
    for (const swap of swaps) {
        const removed = new Set(swap.current.lines.map(line => getTradeKey(line.trade)));
        const added = swap.suggested.lines.map(line => ({ trade: line.trade, quantity: line.purchases }));
        const addedKeys = new Set(added.map(line => getTradeKey(line.trade)));
        const next: CartItem[] = [];
        let inserted = false;
        for (const item of cart) {
            const key = getTradeKey(item.trade);
            if (removed.has(key) && !inserted) {
                next.push(...added);
                inserted = true;
            }
            if (!removed.has(key) && !addedKeys.has(key)) { next.push(item); }
        }
        cart = inserted ? next : [...next, ...added];
    }
    return cart;
}

/** What comparing an item's lines with its plan reads */
interface SwapContext {
    readonly converter: CurrencyConverter;
    readonly input: CheaperCartInput;
    /** The cart's stops as it is */
    readonly stops: number;
}

/**
 * Compare an item's cart lines with its plan
 * @param need - The item's need and lines
 * @param plan - The planner's plan for it
 * @param context - Converter, current trades and the cart
 * @returns The swap, whether worth it or not
 */
function toSwap(need: CartNeed, plan: BulkNeedPlan, context: SwapContext): CartSwap {
    let covered = 0;
    let unavailable = 0;
    for (const line of need.lines) {
        const purchases = purchasesNow(line, context.input.getTrade);
        if (purchases < line.quantity) { unavailable++; }
        covered += purchases * (getSoldStack(line.trade.resultItem, context.converter.blockConversions)?.units ?? 0);
    }
    const shortfall = Math.max(0, need.amount - covered);
    const current = { ...costOfLines(need.lines, context.converter), lines: need.lines, unavailable, shortfall };
    const suggested = { ...costOfPlan(plan.lines), lines: plan.lines, received: plan.received, shortfall: plan.shortfall };
    const swap: CartSwap = {
        current, suggested,
        name: need.item,
        wanted: need.amount,
        saving: current.value === undefined ? undefined : current.value - suggested.value,
        fixes: shortfall > 0 && plan.shortfall < shortfall,
        stopChange: 0,
    };
    return { ...swap, stopChange: countStops(applySwaps(context.input.items, [swap])) - context.stops };
}

/**
 * Find a cheaper cart for the same items: plan every item of the cart at
 * once (cheapest, sharing the shops' stock, ADR-041) and keep the plans that
 * are clearly cheaper ({@link CHEAPER_CART}) and get as much, or that
 * replace lines which cannot be made in full any more
 * @param input - The cart, the current trades and exchange rates
 * @returns The swaps worth making, or undefined when there are none
 *
 * @example
 * const cheaper = findCheaperCart({ items: cartStore.items, trades, getTrade, rates, blockConversions });
 * cheaper?.saving; // 14, in cheaper.reference
 */
export function findCheaperCart(input: CheaperCartInput): CheaperCart | undefined {
    const { blockConversions } = input;
    const needs = getCartNeeds(getPurchaseLines(input.items, blockConversions), blockConversions, input.isCurrency);
    if (needs.length === 0) { return undefined; }
    const cartTrades = needs.flatMap(need => need.lines.map(line => input.getTrade(getTradeKey(line.trade)) ?? line.trade));
    const reference = rankReferenceCurrencies(cartTrades, input.rates, blockConversions)[0] ?? BASE_CURRENCY;
    const converter = createCurrencyConverter(input.rates, reference, blockConversions);
    const plan = planBulkPurchase(needs, findTradesSelling(input.trades, needs, blockConversions), converter, { isHidden: input.isExcluded, isCurrency: input.isCurrency });
    const context: SwapContext = { converter, input, stops: countStops(input.items) };
    const swaps = needs.flatMap((need, index) => {
        const planned = plan.needs[index];
        const swap = planned && toSwap(need, planned, context);
        return swap && isWorthIt(swap) ? [swap] : [];
    });
    if (swaps.length === 0) { return undefined; }

    const cartValue = needs.reduce((sum, need) => sum + (costOfLines(need.lines, converter).value ?? 0), 0);
    const saving = swaps.reduce((sum, swap) => sum + (swap.saving ?? 0), 0);
    return {
        swaps, saving,
        reference: converter.reference,
        savingShare: cartValue > 0 ? saving / cartValue : 0,
        estimated: swaps.some(swap => swap.current.estimated || swap.suggested.estimated),
        unavailable: swaps.reduce((sum, swap) => sum + (swap.fixes ? swap.current.unavailable : 0), 0),
        stops: { before: context.stops, after: countStops(applySwaps(input.items, swaps)) },
    };
}
