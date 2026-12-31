import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import { type BargainOptions, describeBargain, findBargains } from './bargains.js';
import type { BlockConversions } from './block-conversions.js';

interface Offer {
    readonly owner: string;
    readonly x?: number;
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock?: number;
}

function makeTrade({ owner, x = (owner.codePointAt(0) ?? 0) * 100, gives, takes, stock = 5 }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock: stock * gives[0],
        },
        { shopOwner: owner, location: `${String(x)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

/**
 * An elytra for this many diamonds
 * @param owner - The seller
 * @param diamonds - Its price
 * @param more - Other details of the offer
 * @returns The trade
 */
const elytra = (owner: string, diamonds: number, more: Partial<Offer> = {}): Trade => makeTrade({ owner, gives: [1, 'ELYTRA'], takes: [diamonds, 'DIAMOND'], ...more });

const VALUES: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 9, 'Elytra': 900, 'Cobblestone': 1, 'Nether star': 1000 };
const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };
const OPTIONS: BargainOptions = {
    getValue: name => VALUES[name],
    isCurrency: name => ['emerald', 'diamond', 'nether star'].includes(name.toLowerCase()),
    diamondValue: 9,
    blockConversions: CONVERSIONS,
};

describe('findBargains', () => {
    test('finds an offer far below the other owners and what it saves', () => {
        const [bargain, ...rest] = findBargains([elytra('Ann', 10), elytra('Ben', 20), elytra('Cy', 20), elytra('Dee', 25)], OPTIONS);
        expect(rest).toEqual([]);
        expect(bargain).toMatchObject({ trade: { shopOwner: 'Ann' }, usualPrice: 20, owners: 3, discount: 0.5, saving: 10, savingValue: 90, samePrice: 0 });
    });

    test('a price most owners ask is no bargain, and other shops at it are counted', () => {
        expect(findBargains([elytra('Ann', 10), elytra('Ben', 10), elytra('Cy', 10), elytra('Dee', 20)], OPTIONS)).toEqual([]);
        const [bargain] = findBargains([
            elytra('Ann', 10), elytra('Ben', 10, { stock: 1 }),
            elytra('Cy', 20, { stock: 20 }), elytra('Dee', 20, { stock: 20 }), elytra('Eve', 20, { stock: 20 }),
        ], OPTIONS);
        expect(bargain).toMatchObject({ samePrice: 1 });
        expect(bargain?.usualPrice).toBeGreaterThan(15);
    });

    test('the seller\'s own dearer shops do not make the usual price', () => {
        expect(findBargains([elytra('Ann', 10), elytra('Ann', 30, { x: 500 }), elytra('Ben', 11)], OPTIONS)).toEqual([]);
    });

    test('leaves out shops the player hid and offers out of stock, also as the usual price', () => {
        const trades = [elytra('Ann', 10), elytra('Ben', 10), elytra('Cy', 20), elytra('Dee', 20)];
        expect(findBargains(trades, { ...OPTIONS, isHidden: trade => trade.shopOwner === 'Ben' })).toHaveLength(1);
        expect(findBargains(trades, { ...OPTIONS, isHidden: trade => ['Cy', 'Dee'].includes(trade.shopOwner ?? '') })).toEqual([]);
        expect(findBargains([elytra('Ann', 10, { stock: 0 }), elytra('Ben', 20)], OPTIONS)).toEqual([]);
    });

    test('needs a small discount, a saving of 5 diamonds and a valuable item or a currency', () => {
        expect(findBargains([elytra('Ann', 18), elytra('Ben', 20)], OPTIONS)).toEqual([]);
        expect(findBargains([elytra('Ann', 3), elytra('Ben', 7)], OPTIONS)).toEqual([]);
        const cobble = [makeTrade({ owner: 'Ann', gives: [128, 'COBBLESTONE'], takes: [9, 'DIAMOND'] }), makeTrade({ owner: 'Ben', gives: [64, 'COBBLESTONE'], takes: [9, 'DIAMOND'] })];
        expect(findBargains(cobble, OPTIONS)).toEqual([]);
        const emeralds = [makeTrade({ owner: 'Ann', gives: [128, 'EMERALD'], takes: [9, 'DIAMOND'] }), makeTrade({ owner: 'Ben', gives: [64, 'EMERALD'], takes: [9, 'DIAMOND'] })];
        expect(findBargains(emeralds, OPTIONS)).toMatchObject([{ saving: 9, savingValue: 81 }]);
    });

    test('a saving is worth at most what the trade gives, and ranks across currencies', () => {
        const stars = [makeTrade({ owner: 'Ann', gives: [1, 'ELYTRA'], takes: [1, 'NETHER_STAR'] }), makeTrade({ owner: 'Ben', gives: [1, 'ELYTRA'], takes: [10, 'NETHER_STAR'] })];
        const emeralds = [makeTrade({ owner: 'Cy', gives: [128, 'EMERALD'], takes: [9, 'DIAMOND'] }), makeTrade({ owner: 'Dee', gives: [64, 'EMERALD'], takes: [9, 'DIAMOND'] })];
        expect(findBargains([...emeralds, ...stars], OPTIONS).map(bargain => [bargain.trade.shopOwner, bargain.saving, bargain.savingValue]))
            .toEqual([['Ann', 9, 900], ['Cy', 9, 81]]);
    });
});

describe('describeBargain', () => {
    test('tells the trade as listed and the money in the unit people count in', () => {
        const trades = [
            makeTrade({ owner: 'Ann', gives: [1, 'ELYTRA'], takes: [1, 'DIAMOND_BLOCK'] }),
            makeTrade({ owner: 'Ben', gives: [1, 'ELYTRA'], takes: [2, 'DIAMOND_BLOCK'] }),
        ];
        const [bargain] = findBargains(trades, OPTIONS);
        expect(bargain && describeBargain(bargain, CONVERSIONS)).toEqual({
            give: '1 Diamond block', get: '1 Elytra', saving: '1 Diamond block', percent: 50, usual: '2 Diamond block',
        });
        const [plain] = findBargains([elytra('Ann', 10), elytra('Ben', 20)], OPTIONS);
        expect(plain && describeBargain(plain, CONVERSIONS)).toMatchObject({ give: '10 Diamond', saving: '10 Diamond', usual: '20 Diamond' });
    });
});
