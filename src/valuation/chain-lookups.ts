/**
 * Chain Lookups
 *
 * What the trade chain scan (ADR-047) needs from a valuation: which items
 * are currencies, what shops pay for each in emeralds (so a chain's profit
 * can be cashed in), and which currencies it starts from. Used by the page
 * and by the chain scan worker, which restores the valuation itself.
 *
 * @module valuation/chain-lookups
 */

import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { getPairPrice } from './item-identity.js';
import { BASE_CURRENCY, type Valuation } from './valuation-model.js';

/**
 * What a scan starts from: what players hold to spend. Blocks count in base
 * units (a diamond block is 9 diamonds). Gold and iron are left out (no shop
 * buys them back for emeralds), and so are tokens worth hundreds of diamonds
 * that hardly anyone holds (vote diamonds).
 */
const START_CURRENCIES: readonly string[] = [
    'diamond', 'emerald', 'bb coin', 'sota', 'inactivity ticket',
    'inactivity certificate', 'playtime certificate', 'netherite ingot', 'bank note',
];

/** Value lookups of the chain search, from one valuation */
export interface ChainLookups {
    /** Whether an item is a currency shops buy back: chains end in one */
    readonly isCurrency: (name: string) => boolean;
    /** Emeralds shops pay for one unit of a currency (its sell rate), or undefined for anything else */
    readonly getCashValue: (name: string) => number | undefined;
    /** Market value of one unit, in emeralds */
    readonly getValue: (name: string) => number | undefined;
    /** Emerald value of a diamond, if the data prices it */
    readonly diamondValue: number | undefined;
}

/**
 * The chain search's lookups for a valuation. Emerald is what values count
 * in, so it is always a currency worth 1.
 * @param valuation - Valuation of the shop data
 * @returns Lookups
 */
export function createChainLookups(valuation: Pick<Valuation, 'currencies' | 'getValue'>): ChainLookups {
    const graph = valuation.currencies;
    const base = BASE_CURRENCY.toLowerCase();
    const known = new Set([base, ...graph.currencies.map(name => name.toLowerCase())]);
    const isCurrency = (name: string): boolean => known.has(name.toLowerCase());
    return {
        isCurrency,
        getCashValue: (name) => {
            if (name.toLowerCase() === base) { return 1; }
            return isCurrency(name) ? graph.quote(name, BASE_CURRENCY)?.sell : undefined;
        },
        getValue: name => valuation.getValue(name),
        diamondValue: valuation.getValue('Diamond'),
    };
}

/**
 * An item's name without the enchantments that tell a real token from a fake
 * @param name - Valuation name, e.g. "Bb coin [loyalty 10]"
 * @returns Lowercase name, e.g. "bb coin"
 */
function baseName(name: string): string {
    return name.replace(/ \[[^\]]*\]$/, '').toLowerCase();
}

/**
 * The start currencies as the shop data names them: for each, the priced
 * item most trades use (the real token, enchantments and all, not a renamed
 * fake)
 * @param trades - All trades
 * @param getValue - Market value lookup: unpriced items are left out
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Valuation names, in the order of the start list
 *
 * @example
 * findStartCurrencies(trades, getValue, settings.blockConversions); // ['Diamond', 'Emerald', 'Bb coin [loyalty 10]', …]
 */
export function findStartCurrencies(
    trades: readonly Trade[],
    getValue: (name: string) => number | undefined,
    blockConversions: Readonly<BlockConversions>
): readonly string[] {
    const wanted = new Set(START_CURRENCIES);
    const counts = new Map<string, Map<string, number>>();
    for (const trade of trades) {
        const lot = getPairPrice(trade, blockConversions);
        if (!lot) { continue; }
        for (const name of [lot.costName, lot.resultName]) {
            const key = baseName(name);
            if (!wanted.has(key)) { continue; }
            const names = counts.get(key) ?? new Map<string, number>();
            names.set(name, (names.get(name) ?? 0) + 1);
            counts.set(key, names);
        }
    }
    return START_CURRENCIES.flatMap((key) => {
        const priced = [...(counts.get(key) ?? [])].filter(([name]) => getValue(name) !== undefined);
        const [mostUsed] = priced.toSorted((a, b) => b[1] - a[1]);
        return mostUsed ? [mostUsed[0]] : [];
    });
}
