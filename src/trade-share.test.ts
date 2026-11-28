import { describe, expect, test } from 'vitest';

import { createTrade, plainItem } from './test-fixtures.js';
import { formatAdvertisement, formatChatMessage, formatChatMessages, formatCoordinates, formatCoordinatesList } from './trade-share.js';
import type { Trade } from './types.js';

const located = (trade: Trade, overrides: Partial<Trade>): Trade => ({ ...trade, x: 120, y: 64, z: -300, ...overrides });
const resultFor = (trade: Trade) => ({ trade, displayName: trade.resultName, displayAmount: trade.resultAmount });

describe('formatCoordinates', () => {
    test('lists x, y and z separated by spaces', () => {
        expect(formatCoordinates(located(createTrade(1, 1, 'Diamond', 1), {}))).toBe('120 64 -300');
    });
});

describe('formatCoordinatesList', () => {
    test('lists each shop once, one per line', () => {
        const here = located(createTrade(1, 1, 'Diamond', 1), {});
        const there = located(createTrade(1, 1, 'Gold Ingot', 1), { x: 5, y: 70, z: 9 });
        expect(formatCoordinatesList([here, there, here])).toBe('120 64 -300\n5 70 9');
    });
});

describe('formatChatMessages', () => {
    test('has a line per trade', () => {
        const first = resultFor(located(createTrade(1, 1, 'Diamond', 1), { shopOwner: 'Valeria' }));
        const second = resultFor(located(createTrade(4, 2, 'Gold Ingot', 1), {}));
        expect(formatChatMessages([first, second]).split('\n')).toEqual([formatChatMessage(first), formatChatMessage(second)]);
    });
});

describe('formatAdvertisement', () => {
    test('names the shop and its location above its aligned offers', () => {
        const palace = { shopName: 'Diamond Palace', shopOwner: 'Valeria' };
        const diamond = resultFor(located(createTrade(1, 1, 'Diamond', 1), palace));
        const gold = resultFor(located(createTrade(16, 10, 'Gold Ingot', 1), palace));
        expect(formatAdvertisement([diamond, gold])).toBe([
            'Diamond Palace by Valeria. Location 120, 64, -300',
            '**Selling:**',
            '```',
            ' 1 Diamond    ->  1 Emerald',
            '16 Gold Ingot -> 10 Emerald',
            '```',
        ].join('\n'));
    });

    test('groups trades by shop, in order of first appearance', () => {
        const mine = { shopOwner: 'Valeria' };
        const theirs = { shopOwner: 'Steve', x: 5, y: 70, z: 9 };
        const advertisement = formatAdvertisement([
            resultFor(located(createTrade(1, 1, 'Diamond', 1), mine)),
            resultFor(located(createTrade(1, 1, 'Gold Ingot', 1), theirs)),
            resultFor(located(createTrade(2, 1, 'Iron Ingot', 1), mine)),
        ]);
        const shops = advertisement.split('\n\n');
        expect(shops).toHaveLength(2);
        expect(shops[0]).toContain('Shop of Valeria. Location 120, 64, -300');
        expect(shops[0]).toContain('Diamond');
        expect(shops[0]).toContain('Iron Ingot');
        expect(shops[1]).toContain('Shop of Steve. Location 5, 70, 9');
    });

    test('lists every cost item and names the dimension', () => {
        const trade = located(createTrade(1, 1, 'Elytra', 1, 'the_nether'), { item2: plainItem('DIAMOND', 3) });
        const advertisement = formatAdvertisement([resultFor(trade)]);
        expect(advertisement).toContain('Shop. Location 120, 64, -300 in the Nether');
        expect(advertisement).toContain('1 Elytra -> 1 Emerald + 3 Diamond');
    });
});

describe('formatChatMessage', () => {
    test('names the owner, the deal and the location', () => {
        const trade = located(createTrade(1, 1, 'Diamond', 1), { shopOwner: 'ValeriaShares' });
        expect(formatChatMessage(resultFor(trade))).toBe('ValeriaShares sells 1 Diamond for 1 Emerald at 120, 64, -300');
    });

    test('does not name an unknown owner', () => {
        const trade = located(createTrade(4, 2, 'Diamond', 1), {});
        expect(formatChatMessage(resultFor(trade))).toBe('Selling 4 Diamond for 2 Emerald at 120, 64, -300');
    });

    test('lists both cost items', () => {
        const trade = located(createTrade(1, 1, 'Elytra', 1), { item2: plainItem('DIAMOND', 3) });
        expect(formatChatMessage(resultFor(trade))).toContain('for 1 Emerald + 3 Diamond at');
    });

    test('uses the displayed name and amount, such as a shulker box\'s contents', () => {
        const trade = located(createTrade(1, 1, 'Shulker Box', 1), {});
        expect(formatChatMessage({ trade, displayName: 'Cobblestone', displayAmount: 1728 })).toContain('Selling 1728 Cobblestone for');
    });

    test('names the dimension outside the overworld', () => {
        expect(formatChatMessage(resultFor(located(createTrade(1, 1, 'Diamond', 1, 'the_nether'), {})))).toMatch(/in the Nether$/);
        expect(formatChatMessage(resultFor(located(createTrade(1, 1, 'Diamond', 1, 'the_end'), {})))).toMatch(/in the End$/);
    });
});
