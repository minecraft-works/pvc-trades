import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Recipe, Shop, Trade } from '../types.js';
import { collectShopSuggestions, createShopSuggestionSource, rankShopSuggestions } from './shop-suggestions.js';

function makeTrade(shop: Partial<Shop>, resultType = 'DIAMOND', stock = 5): Trade {
    const recipe: Recipe = {
        resultItem: { type: resultType, name: '', amount: 1 },
        item1: { type: 'EMERALD', name: '', amount: 4 },
        stock,
    };
    return processTrade(recipe, { location: '0.0, 64.0, 0.0', world: 'World', recipes: [], ...shop }, []);
}

const vendor = { shopName: 'End Item Vendor', shopOwner: '.aus3z', location: '-1087.0, 65.0, -7251.0' };
const bank = { shopName: 'The Bank', shopOwner: '.aus3z', location: '10.0, 64.0, 10.0' };

/**
 * A distinct location per test shop
 * @param index - Shop number
 * @returns Location string
 */
function at(index: number): string {
    return `${index}.0, 64.0, 0.0`;
}
describe('collectShopSuggestions', () => {
    const trades = [
        makeTrade(vendor, 'ELYTRA'),
        makeTrade(vendor, 'END_ROD'),
        makeTrade(vendor, 'DRAGON_HEAD', 0),
        makeTrade(bank),
        makeTrade({ shopOwner: 'Nameless', location: '500.0, 64.0, 0.0' }),
    ];

    test('counts in-stock trades and distinct shop locations per owner', () => {
        const owner = collectShopSuggestions(trades).find(s => s.kind === 'owner' && s.label === '.aus3z');
        expect(owner).toEqual({ kind: 'owner', filter: { owner: '.aus3z' }, label: '.aus3z', detail: '2 shops · 3 trades', trades: 3 });
    });

    test('lists named shops with their owner; unnamed shops only through the owner', () => {
        const suggestions = collectShopSuggestions(trades);
        expect(suggestions.find(s => s.label === 'End Item Vendor')).toEqual({
            kind: 'shop',
            filter: { owner: '.aus3z', shop: 'End Item Vendor' },
            label: 'End Item Vendor',
            detail: 'by .aus3z · 2 trades',
            trades: 2,
        });
        expect(suggestions.filter(s => s.filter.owner === 'Nameless').map(s => s.kind)).toEqual(['owner']);
    });

    test('ranking keeps same-named shops of different owners apart', () => {
        const suggestions = collectShopSuggestions([
            makeTrade({ shopName: 'Currency conversion', shopOwner: 'Ann' }),
            makeTrade({ shopName: 'Currency conversion', shopOwner: 'Ben' }),
        ]);
        const ranked = rankShopSuggestions(suggestions, 'currency', 5);
        expect(ranked.map(s => s.detail)).toEqual(['by Ann · 1 trade', 'by Ben · 1 trade']);
    });
});

describe('rankShopSuggestions', () => {
    const suggestions = collectShopSuggestions([
        ...['Ann', 'Ben', 'Cy'].map((owner, index) => makeTrade({ shopName: 'Valuables', shopOwner: owner, location: at(index) })),
        makeTrade({ shopName: 'Valuables', shopOwner: 'Dee', location: at(3) }, 'DIAMOND'),
        makeTrade({ shopName: 'Valuables', shopOwner: 'Dee', location: at(3) }, 'GOLD_INGOT'),
        makeTrade({ shopName: 'Valuables and Services', shopOwner: 'Eve', location: at(4) }),
        makeTrade({ shopName: 'Dark Lantern', shopOwner: 'ValeriaShares', location: at(5) }),
        makeTrade({ shopOwner: 'Bluevalley', location: at(6) }),
    ]);

    test('a player comes before shops that match as well, even with a longer name', () => {
        expect(rankShopSuggestions(suggestions, 'val', 3)[0]).toMatchObject({ kind: 'owner', label: 'ValeriaShares' });
    });

    test('a shop name used by many owners is listed once, the busiest first, before repeats', () => {
        const ranked = rankShopSuggestions(suggestions, 'val', 5);
        expect(ranked.map(s => s.label)).toEqual(['ValeriaShares', 'Valuables', 'Valuables and Services', 'Bluevalley', 'Valuables']);
        expect(ranked[1]?.filter.owner).toBe('Dee');
    });

    test('a shop whose name starts with the text beats a player who only contains it', () => {
        expect(rankShopSuggestions(suggestions, 'valley', 3).map(s => s.label)).toEqual(['Bluevalley']);
        const ranked = rankShopSuggestions(suggestions, 'val', 3).map(s => s.label);
        expect(ranked).not.toContain('Bluevalley');
    });
});

describe('createShopSuggestionSource', () => {
    test('computes the suggestions once per trade list', () => {
        const suggestionsOf = createShopSuggestionSource();
        const trades = [makeTrade(vendor)];
        const first = suggestionsOf(trades);
        expect(suggestionsOf(trades)).toBe(first);
        const next = suggestionsOf([...trades, makeTrade(bank)]);
        expect(next).not.toBe(first);
        expect(next.map(s => s.label)).toContain('The Bank');
    });
});
