import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { CurrencyGraph, Quote } from '../valuation/currency-graph.js';
import { createCurrencyConverter, createCurrencyTest, isPaidInCurrency, rankPayoutCurrencies, rankReferenceCurrencies, type RateSource } from './bulk-rates.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
};

const quote = (mid: number): Quote => ({ mid, buy: mid, sell: mid, via: [], crossed: false });

/**
 * Diamond and Emerald have tight rates; a coin only a composed rate; sand only an emerald value
 * @returns The rates
 */
function rates(): RateSource {
    const mids: Readonly<Record<string, number>> = { 'bb coin|emerald': 20, 'bb coin|diamond': 0.125 };
    const currencies: CurrencyGraph = {
        currencies: ['Diamond', 'Emerald', 'Bb coin'],
        quote: (item, currency) => {
            const mid = mids[`${item.toLowerCase()}|${currency.toLowerCase()}`];
            return mid === undefined ? undefined : quote(mid);
        },
    };
    const values: Readonly<Record<string, number>> = { Emerald: 1, Diamond: 160, Sand: 0.05 };
    return {
        currencies,
        tightRates: new Map([['emerald', 1], ['diamond', 160]]),
        getValue: name => values[name],
    };
}

describe('createCurrencyConverter', () => {
    test('converts the reference currency and its block exactly', () => {
        const converter = createCurrencyConverter(rates(), 'Emerald', CONVERSIONS);
        expect(converter.reference).toBe('Emerald');
        expect(converter.convert('Emerald', 5)).toEqual({ value: 5, estimated: false });
        expect(converter.convert('Emerald block', 2)).toEqual({ value: 18, estimated: false });
    });

    test('a block as the reference counts in blocks', () => {
        const converter = createCurrencyConverter(rates(), 'Emerald block', CONVERSIONS);
        expect(converter.reference).toBe('Emerald');
        expect(converter.convert('Emerald', 18)).toEqual({ value: 2, estimated: false });
    });

    test('converts between tight currencies firmly', () => {
        expect(createCurrencyConverter(rates(), 'Emerald', CONVERSIONS).convert('Diamond', 2)).toEqual({ value: 320, estimated: false });
        expect(createCurrencyConverter(rates(), 'Diamond', CONVERSIONS).convert('Emerald block', 32)).toEqual({ value: 1.8, estimated: false });
    });

    test('a composed rate or emerald values only give an estimate', () => {
        const converter = createCurrencyConverter(rates(), 'Emerald', CONVERSIONS);
        expect(converter.convert('Bb coin', 3)).toEqual({ value: 60, estimated: true });
        expect(converter.convert('Sand', 100)).toEqual({ value: 5, estimated: true });
        expect(createCurrencyConverter(rates(), 'Diamond', CONVERSIONS).convert('Sand', 3200)).toEqual({ value: 1, estimated: true });
    });

    test('has no value for what has no rate', () => {
        expect(createCurrencyConverter(rates(), 'Emerald', CONVERSIONS).convert('Dirt', 1)).toBeUndefined();
        expect(createCurrencyConverter(rates(), 'Bb coin', CONVERSIONS).convert('Sand', 1)).toBeUndefined();
    });
});

/**
 * A stack of golden carrots paid with an item, or two
 * @param type - Type of the payment
 * @param amount - Its amount
 * @param second - Type of a second payment item, if any
 * @returns The trade
 */
const paying = (type: string, amount = 1, second?: string): Trade => processTrade(
    {
        resultItem: { type: 'GOLDEN_CARROT', name: '', amount: 64 },
        item1: { type, amount, name: '' },
        item2: second ? { type: second, name: '', amount: 1 } : undefined,
        stock: 5,
    },
    { shopOwner: 'Ann', location: '0.0, 64.0, 0.0', world: 'World', recipes: [] },
    []
);

describe('rankReferenceCurrencies', () => {

    test('ranks the currencies the offers are paid in, most used first, with Emerald always offered', () => {
        const trades = [paying('DIAMOND'), paying('DIAMOND_BLOCK'), paying('EMERALD_BLOCK')];
        expect(rankReferenceCurrencies(trades, rates(), CONVERSIONS)).toEqual(['Diamond', 'Emerald']);
        expect(rankReferenceCurrencies([paying('DIAMOND')], rates(), CONVERSIONS)).toEqual(['Diamond', 'Emerald']);
        expect(rankReferenceCurrencies([], rates(), CONVERSIONS)).toEqual(['Emerald']);
    });

    test('ignores goods and two-item costs; ties follow the order of the exchange rates', () => {
        const trades = [paying('SAND', 64), paying('DIAMOND', 1, 'EMERALD'), paying('EMERALD'), paying('DIAMOND')];
        expect(rankReferenceCurrencies(trades, rates(), CONVERSIONS)).toEqual(['Diamond', 'Emerald']);
    });
});

const buyer = (type: string, amount = 1): Trade => processTrade(
    { stock: 5, resultItem: { type, amount, name: '' }, item1: { type: 'GOLDEN_CARROT', name: '', amount: 64 } },
    { location: '0.0, 64.0, 0.0', shopOwner: 'Farmer', world: 'World', recipes: [] },
    []
);

describe('rankPayoutCurrencies', () => {
    test('ranks the currencies the buyers pay out, not what they take', () => {
        expect(rankPayoutCurrencies([buyer('DIAMOND'), buyer('DIAMOND_BLOCK'), buyer('SAND', 64)], rates(), CONVERSIONS)).toEqual(['Diamond', 'Emerald']);
        expect(rankPayoutCurrencies([], rates(), CONVERSIONS)).toEqual(['Emerald']);
    });
});

describe('createCurrencyTest', () => {
    const isCurrency = createCurrencyTest(['Diamond', 'Emerald'], CONVERSIONS);

    test('counts the core currencies, their blocks and boxes of them, and the currency lenses as money', () => {
        expect(isCurrency({ type: 'DIAMOND', name: '', amount: 3 })).toBe(true);
        expect(isCurrency({ type: 'EMERALD_BLOCK', name: '', amount: 1 })).toBe(true);
        expect(isCurrency({ type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND_BLOCK'] })).toBe(true);
        expect(isCurrency({ type: 'PAPER', name: 'Inactivity Ticket', amount: 2 })).toBe(true);
        expect(isCurrency({ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { loyalty: 10 } })).toBe(true);
    });

    test('counts goods and look-alikes as goods', () => {
        expect(isCurrency({ type: 'COBBLESTONE', name: '', amount: 64 })).toBe(false);
        expect(isCurrency({ type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x BIRCH_LOG', '- 64x BONE_BLOCK'] })).toBe(false);
        expect(isCurrency({ type: 'DIRT', name: 'Diamond', amount: 1 })).toBe(false);
        expect(isCurrency({ type: 'NETHERITE_INGOT', name: '', amount: 1 })).toBe(false);
    });

    test('a trade is paid in currency only when both cost items are', () => {
        const diamonds = { type: 'DIAMOND', name: '', amount: 1 };
        expect(isPaidInCurrency({ item1: diamonds }, isCurrency)).toBe(true);
        expect(isPaidInCurrency({ item1: diamonds, item2: { type: 'HAY_BLOCK', name: '', amount: 1 } }, isCurrency)).toBe(false);
    });
});
