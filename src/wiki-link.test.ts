import { describe, expect, it } from 'vitest';

import type { Item, Trade } from './types.js';
import { getTradeWikiLinks, getWikiLink } from './wiki-link.js';

const item = (type: string, name = ''): Item => ({ type, name, amount: 1 });

describe('getWikiLink', () => {
    it('searches the wiki for the type name', () => {
        expect(getWikiLink(item('TOTEM_OF_UNDYING'))).toEqual({
            name: 'Totem of undying',
            url: 'https://minecraft.wiki/w/Special:Search?search=totem+of+undying&go=Go',
        });
    });

    it('links a renamed item by its type, not its custom name', () => {
        expect(getWikiLink(item('DIAMOND', 'Vote Diamond'))?.name).toBe('Diamond');
    });

    it('has no link for a type that is not a vanilla material', () => {
        expect(getWikiLink(item('minecraft:stone'))).toBeUndefined();
        expect(getWikiLink(item(''))).toBeUndefined();
    });
});

describe('getTradeWikiLinks', () => {
    it('lists the sold item first and each type once', () => {
        const trade = { resultItem: item('BELL'), item1: item('EMERALD'), item2: item('BELL') } as Trade;
        expect(getTradeWikiLinks(trade).map(link => link.name)).toEqual(['Bell', 'Emerald']);
    });

    it('links the contents of a filled shulker box instead of the box', () => {
        const shulker: Item = { ...item('RED_SHULKER_BOX'), lore: ['- 64x RED_WOOL', '- 32x DIAMOND'] };
        const trade = { resultItem: shulker, item1: item('EMERALD') } as Trade;
        expect(getTradeWikiLinks(trade).map(link => link.name)).toEqual(['Red wool', 'Diamond', 'Emerald']);
    });

    it('links only the most plentiful contents of a mixed shulker box, skipping lines that are no item', () => {
        const shulker: Item = { ...item('SHULKER_BOX'), lore: ['- 1x TORCH', '- 2x From Spawn :O', '- 3x DIRT', '- 4x STONE', '- 5x GRAVEL', '- 6x SAND'] };
        const trade = { resultItem: shulker, item1: item('EMERALD') } as Trade;
        expect(getTradeWikiLinks(trade).map(link => link.name)).toEqual(['Sand', 'Gravel', 'Stone', 'Dirt', 'Emerald']);
    });

    it('links an empty shulker box itself', () => {
        const trade = { resultItem: item('RED_SHULKER_BOX'), item1: item('EMERALD') } as Trade;
        expect(getTradeWikiLinks(trade).map(link => link.name)).toEqual(['Red shulker box', 'Emerald']);
    });
});
