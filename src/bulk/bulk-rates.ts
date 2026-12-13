/**
 * Prices in one currency for the bulk buy planner (ADR-041): offers paid in
 * different currencies are compared by converting what they cost into a
 * reference currency through the exchange rates (ADR-019, ADR-037). Pure.
 *
 * A conversion is firm when the cost is the reference currency itself (or
 * its block), or when both currencies have a tight emerald rate, the rates
 * the Deal % also compares cash with (ADR-037). Otherwise it is an estimate,
 * shown as "≈": a rate composed through the currency graph, or else the
 * emerald values of the items.
 *
 * @module bulk/bulk-rates
 */

import { isStackInLens, type Lens, LENSES } from '../search/lenses.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { getItemComponents, type ItemComponent, toBaseUnit } from '../valuation/item-identity.js';
import { BASE_CURRENCY, type Valuation } from '../valuation/valuation-model.js';
import { getSoldStack, toPlainKey } from './bulk-item.js';

/** What a conversion reads from a {@link Valuation} */
export type RateSource = Pick<Valuation, 'currencies' | 'tightRates' | 'getValue'>;

/** No rate at all */
function noRate(): undefined {
    // Nothing to quote before the first data load
}

/** Rates when there are none yet: only costs in the reference currency itself can be compared */
export const NO_RATES: RateSource = {
    currencies: { currencies: [], quote: noRate },
    tightRates: new Map(),
    getValue: noRate,
};

/** An amount in the reference currency */
export interface Conversion {
    readonly value: number;
    /** The rate is not firm: shown as "≈" */
    readonly estimated: boolean;
}

/** Converts amounts of any item into one reference currency */
export interface CurrencyConverter {
    /** Valuation name of the reference currency, in base units (e.g. "Emerald") */
    readonly reference: string;
    /**
     * The value of an amount in the reference currency
     * @param name - Valuation name of what is paid
     * @param amount - How many
     * @returns Value and whether it is an estimate, or undefined without any rate
     */
    readonly convert: (name: string, amount: number) => Conversion | undefined;
    /** Block conversions (valuation settings) the amounts are counted in base units with */
    readonly blockConversions: Readonly<BlockConversions>;
}

/**
 * Create a converter into one reference currency
 * @param source - Exchange rates and item values of the current shop data
 * @param reference - Currency to express prices in, e.g. "Emerald" or "Diamond block"
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The converter
 *
 * @example
 * createCurrencyConverter(valuation, 'Emerald', blockConversions).convert('Diamond block', 1); // { value: 1323, estimated: false }
 */
export function createCurrencyConverter(source: RateSource, reference: string, blockConversions: Readonly<BlockConversions>): CurrencyConverter {
    const target = toBaseUnit(reference, 1, blockConversions);
    const targetKey = target.name.toLowerCase();
    const targetTight = source.tightRates.get(targetKey);
    const targetValue = source.getValue(target.name);

    function convertBase(name: string, amount: number): Conversion | undefined {
        const key = name.toLowerCase();
        if (key === targetKey) { return { value: amount, estimated: false }; }
        const tight = source.tightRates.get(key);
        if (tight !== undefined && targetTight !== undefined) { return { value: amount * tight / targetTight, estimated: false }; }
        const quote = source.currencies.quote(name, target.name);
        if (quote) { return { value: amount * quote.mid, estimated: true }; }
        const value = source.getValue(name);
        if (value !== undefined && targetValue !== undefined && targetValue > 0) { return { value: amount * value / targetValue, estimated: true }; }
        return undefined;
    }

    return {
        blockConversions,
        reference: target.name,
        convert(name, amount) {
            const base = toBaseUnit(name, amount, blockConversions);
            const converted = convertBase(base.name, base.amount);
            return converted && { value: converted.value / target.amount, estimated: converted.estimated };
        },
    };
}

/**
 * What a trade costs per purchase, per currency in base units
 * @param trade - Trade
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Merged components, or undefined when a cost item cannot be priced
 *
 * @example
 * getCostComponents(trade, blockConversions); // [{ name: 'Emerald', amount: 18 }] for "1 Emerald block + 9 Emerald"
 */
export function getCostComponents(
    trade: Readonly<Pick<Trade, 'item1' | 'item2'>>,
    blockConversions: Readonly<BlockConversions>
): readonly ItemComponent[] | undefined {
    const merged = new Map<string, ItemComponent>();
    for (const item of trade.item2 ? [trade.item1, trade.item2] : [trade.item1]) {
        const components = getItemComponents(item, blockConversions);
        if (!components) { return undefined; }
        for (const component of components) {
            const key = component.name.toLowerCase();
            merged.set(key, { name: component.name, amount: (merged.get(key)?.amount ?? 0) + component.amount });
        }
    }
    return [...merged.values()];
}

/**
 * Value of a cost in the reference currency
 * @param cost - Cost per currency
 * @param converter - Converter into the reference currency
 * @returns Value and whether any part is an estimate, or undefined when a part has no rate
 *
 * @example
 * convertCost([{ name: 'Diamond', amount: 2 }], toEmerald); // { value: 320, estimated: false }
 */
export function convertCost(cost: readonly ItemComponent[], converter: CurrencyConverter): Conversion | undefined {
    let value = 0;
    let estimated = false;
    for (const component of cost) {
        const converted = converter.convert(component.name, component.amount);
        if (!converted) { return undefined; }
        value += converted.value;
        estimated ||= converted.estimated;
    }
    return { value, estimated };
}

/** The lenses of money the server or its players issue (search/lenses.ts) */
const MONEY_LENSES: readonly Lens[] = LENSES.filter(lens => lens.id === 'currency' || lens.id === 'community');

/**
 * A test of what counts as money in a cost: a core currency
 * (core_currencies.json, plain, its block or an unnamed shulker box of it)
 * or an item of the Admin Currency or Community Currency lens (coins,
 * certificates, tickets). Anything else (logs, cobblestone, hay) is goods.
 * @param core - Core currencies in base units (`getCoreCurrencies()`)
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Whether an item stack is money
 *
 * @example
 * const isCurrency = createCurrencyTest(['Diamond', 'Emerald']);
 * isCurrency({ type: 'DIAMOND_BLOCK', name: '', amount: 2 });  // true
 * isCurrency({ type: 'COBBLESTONE', name: '', amount: 64 });   // false
 * isCurrency({ type: 'PAPER', name: 'Inactivity Ticket', amount: 1 }); // true
 */
export function createCurrencyTest(core: readonly string[], blockConversions: Readonly<BlockConversions>): (item: Readonly<Item>) => boolean {
    const coreKeys = new Set(core.map(name => toPlainKey(name, blockConversions)));
    return (item) => {
        if (MONEY_LENSES.some(lens => isStackInLens(item, lens))) { return true; }
        const sold = getSoldStack(item, blockConversions);
        return sold?.stack === undefined && sold !== undefined && coreKeys.has(sold.key);
    };
}

/**
 * Whether a trade is paid in money only
 * @param trade - Trade
 * @param isCurrency - What counts as money ({@link createCurrencyTest})
 * @returns True when every cost item is money
 */
export function isPaidInCurrency(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>, isCurrency: (item: Readonly<Item>) => boolean): boolean {
    return isCurrency(trade.item1) && (trade.item2 === undefined || isCurrency(trade.item2));
}

/**
 * The currencies an item's offers are paid in, most used first, to choose
 * the reference currency from: only currencies of the exchange rates
 * (ADR-019), and always Emerald, the currency of the item values
 * @param trades - The item's offers
 * @param source - Exchange rates
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Valuation names in base units; the first is the default reference
 *
 * @example
 * rankReferenceCurrencies(diamondOffers, valuation); // ['Emerald', 'Diamond']
 */
export function rankReferenceCurrencies(
    trades: readonly Trade[],
    source: Pick<RateSource, 'currencies'>,
    blockConversions: Readonly<BlockConversions>
): readonly string[] {
    return rankCurrencies(trades.map(trade => (trade.item2 ? undefined : trade.item1)), source, blockConversions);
}

/**
 * The currencies an item's buyers pay out, most used first: the reference
 * currency of a sale (bulk-sell.ts), as {@link rankReferenceCurrencies} is of a purchase
 * @param trades - Trades that take the item
 * @param source - Exchange rates
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Valuation names in base units; the first is the default reference
 *
 * @example
 * rankPayoutCurrencies(diamondBuyers, valuation); // ['Emerald', 'Diamond']
 */
export function rankPayoutCurrencies(
    trades: readonly Trade[],
    source: Pick<RateSource, 'currencies'>,
    blockConversions: Readonly<BlockConversions>
): readonly string[] {
    return rankCurrencies(trades.map(trade => trade.resultItem), source, blockConversions);
}

/**
 * Currencies of the exchange rates by how many stacks are paid in them, and Emerald
 * @param stacks - What each trade pays with; undefined for a trade that pays with two stacks
 * @param source - Exchange rates
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Valuation names in base units, most used first
 */
function rankCurrencies(
    stacks: readonly (Readonly<Item> | undefined)[],
    source: Pick<RateSource, 'currencies'>,
    blockConversions: Readonly<BlockConversions>
): readonly string[] {
    const known = source.currencies.currencies;
    const order = new Map(known.map((name, index) => [name.toLowerCase(), index]));
    const counts = new Map<string, number>();
    for (const stack of stacks) {
        const paid = stack && getItemComponents(stack, blockConversions);
        const [only] = paid ?? [];
        if (paid?.length === 1 && only && order.has(only.name.toLowerCase())) {
            const key = only.name.toLowerCase();
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    const emerald = BASE_CURRENCY.toLowerCase();
    if (!counts.has(emerald)) { counts.set(emerald, 0); }
    const names = new Map(known.map(name => [name.toLowerCase(), name]));
    return [...counts]
        .toSorted(([a, countA], [b, countB]) => countB - countA || (order.get(a) ?? known.length) - (order.get(b) ?? known.length))
        .map(([key]) => names.get(key) ?? BASE_CURRENCY);
}
