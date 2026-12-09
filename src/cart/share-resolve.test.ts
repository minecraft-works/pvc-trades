import { describe, expect, test } from 'vitest';

import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { SharePayload } from './share-codec.js';
import { describeKey, describeOldCost, mergeCarts, resolveShare, type TradeLookup } from './share-resolve.js';

function trade(overrides: Partial<Trade> = {}): Trade {
    return {
        x: 100,
        y: 64,
        z: -200,
        world: 'overworld',
        item1: { type: 'DIAMOND', name: '', amount: 12 },
        resultItem: { type: 'ELYTRA', name: '', amount: 1 },
        stock: 3,
        displayStock: 3,
        resultText: 'elytra',
        costText: 'diamond',
        loreText: '',
        shulkerItems: undefined,
        resultName: 'Elytra',
        resultAmount: 1,
        costName: 'Diamond',
        ...overrides,
    };
}

function lookupOf(trades: readonly Trade[]): TradeLookup {
    const byKey = new Map(trades.map(item => [getTradeKey(item), item]));
    return { byKey: key => byKey.get(key), all: () => trades };
}

const diamonds = (amount: number): Trade['item1'] => ({ type: 'DIAMOND', name: '', amount });

const elytra = trade();
const elytraKey = getTradeKey(elytra);
const gold = trade({ x: 0, y: 70, z: 5, resultName: 'Gold ingot', costName: 'Emerald', item1: { type: 'EMERALD', name: '', amount: 1 }, resultAmount: 8 });
const goldKey = getTradeKey(gold);

describe('resolveShare', () => {
    test('finds trades by key, in link order', () => {
        const payload: SharePayload = { i: [[goldKey, 2], [elytraKey, 1]] };

        const result = resolveShare(payload, lookupOf([elytra, gold]));

        expect(result.found).toEqual([{ trade: gold, quantity: 2 }, { trade: elytra, quantity: 1 }]);
        expect(result.items).toEqual(result.found);
        expect(result.changed).toEqual([]);
        expect(result.missing).toEqual([]);
    });

    test('a changed price is offered as a replacement with the same quantity', () => {
        const cheaper = trade({ item1: diamonds(10) });

        const result = resolveShare({ i: [[elytraKey, 3]] }, lookupOf([cheaper, gold]));

        expect(result.found).toEqual([]);
        expect(result.changed).toEqual([{ key: elytraKey, trade: cheaper, quantity: 3 }]);
        expect(result.items).toEqual([{ trade: cheaper, quantity: 3 }]);
        expect(result.missing).toEqual([]);
    });

    test('a changed cost item counts when the shop has only one such result', () => {
        const nowEmeralds = trade({ costName: 'Emerald', item1: { type: 'EMERALD', name: '', amount: 4 } });

        const result = resolveShare({ i: [[elytraKey, 1]] }, lookupOf([nowEmeralds]));

        expect(result.changed.map(item => item.trade)).toEqual([nowEmeralds]);
    });

    test('prefers the trade with the same cost item among several of the same result', () => {
        const emeraldOffer = trade({ costName: 'Emerald', item1: { type: 'EMERALD', name: '', amount: 4 } });
        const diamondOffer = trade({ item1: diamonds(9) });

        const result = resolveShare({ i: [[elytraKey, 1]] }, lookupOf([emeraldOffer, diamondOffer]));

        expect(result.changed.map(item => item.trade)).toEqual([diamondOffer]);
    });

    test('an ambiguous replacement is missing instead', () => {
        const first = trade({ item1: diamonds(9) });
        const second = trade({ item1: diamonds(8) });

        const result = resolveShare({ i: [[elytraKey, 1]] }, lookupOf([first, second]));

        expect(result.changed).toEqual([]);
        expect(result.missing).toEqual([elytraKey]);
        expect(result.items).toEqual([]);
    });

    test('a trade of another shop or another result is not a replacement', () => {
        const elsewhere = trade({ x: 101 });
        const otherResult = trade({ resultName: 'Trident' });

        const result = resolveShare({ i: [[elytraKey, 1]] }, lookupOf([elsewhere, otherResult]));

        expect(result.missing).toEqual([elytraKey]);
    });

    test('a result name that merely starts like the old one is not a replacement', () => {
        const longer = trade({ resultName: 'Elytra of doom' });

        expect(resolveShare({ i: [[elytraKey, 1]] }, lookupOf([longer])).missing).toEqual([elytraKey]);
    });

    test('a trade in the link is never taken as the replacement of another', () => {
        const cheaper = trade({ item1: diamonds(10) });
        const cheaperKey = getTradeKey(cheaper);

        const result = resolveShare({ i: [[elytraKey, 1], [cheaperKey, 2]] }, lookupOf([cheaper]));

        expect(result.found).toEqual([{ trade: cheaper, quantity: 2 }]);
        expect(result.missing).toEqual([elytraKey]);
    });

    test('two vanished trades are not both matched to the same replacement', () => {
        const old1 = getTradeKey(trade({ item1: diamonds(14) }));
        const old2 = getTradeKey(trade({ item1: diamonds(15) }));
        const now = trade({ item1: diamonds(10) });

        const result = resolveShare({ i: [[old1, 1], [old2, 1]] }, lookupOf([now]));

        expect(result.changed).toHaveLength(1);
        expect(result.missing).toHaveLength(1);
    });

    test('a key without a shop place can only be missing', () => {
        const result = resolveShare({ i: [['garbage', 1]] }, lookupOf([elytra]));

        expect(result.missing).toEqual(['garbage']);
    });

    test('lists found, changed and missing together in link order', () => {
        const cheaper = trade({ item1: diamonds(10) });
        const gone = '9,9,9,overworld,Gone,Thing|1:1';
        const result = resolveShare({ i: [[gone, 1], [elytraKey, 1], [goldKey, 5]] }, lookupOf([cheaper, gold]));

        expect(result.items.map(item => item.trade)).toEqual([cheaper, gold]);
        expect(result.found.map(item => item.quantity)).toEqual([5]);
        expect(result.missing).toEqual([gone]);
    });

    test('the same key twice counts once with the quantities added', () => {
        const result = resolveShare({ i: [[elytraKey, 2], [goldKey, 1], [elytraKey, 3]] }, lookupOf([elytra, gold]));

        expect(result.items).toEqual([{ trade: elytra, quantity: 5 }, { trade: gold, quantity: 1 }]);
    });

    test('does not index the trades when everything is found', () => {
        let listed = false;
        const lookup: TradeLookup = { byKey: key => (key === elytraKey ? elytra : undefined), all: () => { listed = true; return []; } };

        resolveShare({ i: [[elytraKey, 1]] }, lookup);

        expect(listed).toBe(false);
    });
});

const book = (enchant: string, amount: number): Trade => trade({
    resultName: 'Enchanted book',
    resultItem: { type: 'ENCHANTED_BOOK', name: '', amount: 1, enchant: { [enchant]: 1 } },
    item1: diamonds(amount),
});

describe('resolveShare extras (lore, enchantments, shulker contents)', () => {
    test('a trade with other extras is not the replacement', () => {
        const mendingKey = getTradeKey(book('mending', 5));

        const result = resolveShare({ i: [[mendingKey, 1]] }, lookupOf([book('unbreaking', 5)]));

        expect(result.changed).toEqual([]);
        expect(result.missing).toEqual([mendingKey]);
    });

    test('the trade with the same extras is the replacement, not ambiguous with the others', () => {
        const mendingKey = getTradeKey(book('mending', 5));
        const mendingNow = book('mending', 7);

        const result = resolveShare({ i: [[mendingKey, 2]] }, lookupOf([book('unbreaking', 5), mendingNow]));

        expect(result.changed).toEqual([{ key: mendingKey, trade: mendingNow, quantity: 2 }]);
        expect(result.missing).toEqual([]);
    });

    test('a plain trade is not replaced by one with extras', () => {
        const plainKey = getTradeKey(trade({ resultName: 'Enchanted book' }));

        const result = resolveShare({ i: [[plainKey, 1]] }, lookupOf([book('mending', 5)]));

        expect(result.missing).toEqual([plainKey]);
    });
});

describe('mergeCarts', () => {
    test('adds quantities of trades already in the cart and appends new ones', () => {
        const cart = [{ trade: elytra, quantity: 1 }];

        const merged = mergeCarts(cart, [{ trade: gold, quantity: 2 }, { trade: elytra, quantity: 4 }]);

        expect(merged).toEqual([{ trade: elytra, quantity: 5 }, { trade: gold, quantity: 2 }]);
    });

    test('leaves the given cart alone', () => {
        const cart = [{ trade: elytra, quantity: 1 }];

        mergeCarts(cart, [{ trade: elytra, quantity: 4 }]);

        expect(cart).toEqual([{ trade: elytra, quantity: 1 }]);
    });
});

describe('describeKey', () => {
    test('shows the cost, then the result (give → get), and where', () => {
        expect(describeKey(elytraKey)).toBe('Diamond → Elytra at 100, 64, -200');
    });

    test('shows what it can of a key without a place', () => {
        expect(describeKey('garbage')).toBe('garbage');
    });

    test('leaves out amounts and the hash of custom items', () => {
        expect(describeKey('1,2,3,overworld,Book,Emerald|1:4#k2x9f1')).toBe('Emerald → Book at 1, 2, 3');
    });
});

describe('describeOldCost', () => {
    test('shows the cost amount and item', () => {
        expect(describeOldCost(elytraKey)).toBe('12× Diamond');
    });

    test('shows both amounts of a two-item cost', () => {
        expect(describeOldCost('1,2,3,overworld,Book,Diamond Emerald|1:5:2#abc')).toBe('5 + 2× Diamond Emerald');
    });

    test('is empty when the key has no amounts', () => {
        expect(describeOldCost('1,2,3,overworld,Book,Emerald')).toBe('');
    });
});
