import { describe, expect, it } from 'vitest';

import { EMPTY_SCOPE, type SearchScope } from '../search/scope.js';
import type { Item } from '../types.js';
import { createShownCheck, type GalleryEntry, galleryQuestion, type GallerySearch, layerSpots, matchesBuyingText, stepOption, unsoldBlocker } from './gallery-filter.js';
import type { KeyPress } from './views.js';

/**
 * A key press for the tests
 * @param key - The key
 * @param modifiers - Alt, Ctrl, ⌘ or Shift held
 * @returns The press
 */
function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
    return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers };
}

describe('matchesBuyingText', () => {
    it('needs every word, in any case and order', () => {
        expect(matchesBuyingText('Pink Hub signpost', 'signpost PINK')).toBe(true);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost blue')).toBe(false);
        expect(matchesBuyingText('anything', '  ')).toBe(true);
    });

    it('leaves out excluded terms, a quoted one as a phrase', () => {
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -pink')).toBe(false);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -"hub pink"')).toBe(true);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -"pink hub"')).toBe(false);
    });

    it('treats quotes as grouping only', () => {
        expect(matchesBuyingText('Berserk chestplate', '"berserk"')).toBe(true);
    });
});

/**
 * A search for the tests
 * @param overrides - The fields and pills that differ from an empty search
 * @returns The search
 */
function search(overrides: Partial<Omit<GallerySearch, 'scope'>> & { scope?: Partial<SearchScope> } = {}): GallerySearch {
    return { buy: overrides.buy ?? '', pay: overrides.pay ?? '', scope: { ...EMPTY_SCOPE, ...overrides.scope } };
}

/**
 * A gallery item for the tests
 * @param text - Its text
 * @param stack - Its stack
 * @param place - Whether the search's trades sell or take it, and whether players saw it placed
 * @returns The item
 */
function entry(text: string, stack: Item, place: Partial<Pick<GalleryEntry, 'sold' | 'wanted' | 'placed'>> = {}): GalleryEntry {
    return { text, stacks: [stack], sold: false, wanted: false, placed: false, ...place };
}

describe('createShownCheck', () => {
    const signpost = entry('pink hub signpost filled_map', { type: 'FILLED_MAP', name: 'Pink Hub signpost', amount: 1 });
    const coin = entry('bb coin end_crystal', { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 });
    const claimBlock = entry('mini protection block emerald_ore', { type: 'EMERALD_ORE', name: 'Mini Protection Block', amount: 1 });

    it('shows with All what the shops trade and every unsold one the Buying text names', () => {
        const shown = createShownCheck('all', search({ buy: 'signpost' }));
        expect(shown(signpost)).toBe(true);
        expect(shown({ ...coin, sold: true })).toBe(true);
        expect(shown(coin)).toBe(false);
    });

    it('shows everything with All and no search: the museum', () => {
        expect(createShownCheck('all', search())(coin)).toBe(true);
    });

    it('follows the Buying category for unsold items too: the search filters every view', () => {
        const shown = createShownCheck('all', search({ scope: { buyLens: 'claims' } }));
        expect(shown(claimBlock)).toBe(true);
        expect(shown(coin)).toBe(false);
        expect(createShownCheck('all', search({ scope: { excludedLenses: ['claims'] } }))(claimBlock)).toBe(false);
    });

    it('treats known collectables as Collectables and not Rarities even without lore on Item', () => {
        const votePotion: GalleryEntry = { ...entry('vote potion potion', { type: 'POTION', name: 'Vote Potion', amount: 1 }), collectable: true };
        expect(createShownCheck('all', search({ scope: { buyLens: 'collectables' } }))(votePotion)).toBe(true);
        expect(createShownCheck('all', search({ scope: { buyLens: 'rarities' } }))(votePotion)).toBe(false);
    });

    it('shows what the search\'s trades take only when it names nothing to buy, or names it', () => {
        expect(createShownCheck('shops', search({ pay: 'coin' }))({ ...coin, wanted: true })).toBe(true);
        expect(createShownCheck('shops', search({ scope: { buyLens: 'claims' } }))({ ...coin, wanted: true })).toBe(false);
        expect(createShownCheck('shops', search({ buy: 'coin' }))({ ...coin, wanted: true })).toBe(true);
    });

    it('shows only the shops\' items with In shops, or with a part only shops can answer', () => {
        expect(createShownCheck('shops', search({ buy: 'signpost' }))(signpost)).toBe(false);
        expect(createShownCheck('all', search({ pay: 'diamond' }))(coin)).toBe(false);
        expect(createShownCheck('all', search({ scope: { nearby: { radius: 500, origin: 'spawn' } } }))(coin)).toBe(false);
        expect(createShownCheck('all', search({ pay: 'diamond' }))({ ...coin, sold: true })).toBe(true);
    });

    it('shows with Placed only what players saw placed, of what All shows', () => {
        const placed = createShownCheck('placed', search({ buy: 'signpost' }));
        expect(placed({ ...signpost, placed: true })).toBe(true);
        expect(placed(signpost)).toBe(false);
        expect(placed({ ...coin, placed: true })).toBe(false);
        // Sold and placed, with a part only shops can answer: the shop's item still shows
        expect(createShownCheck('placed', search({ pay: 'diamond' }))({ ...coin, sold: true, placed: true })).toBe(true);
        expect(createShownCheck('placed', search({ pay: 'diamond' }))({ ...signpost, placed: true })).toBe(false);
    });
});

describe('galleryQuestion', () => {
    it('is the same for the same filter and search, however it is typed', () => {
        expect(galleryQuestion('all', search({ buy: 'Map ' }))).toBe(galleryQuestion('all', search({ buy: 'map' })));
    });

    it('is a new one for another filter, text or pill', () => {
        const asked = galleryQuestion('all', search({ buy: 'map' }));
        expect(galleryQuestion('shops', search({ buy: 'map' }))).not.toBe(asked);
        expect(galleryQuestion('all', search({ buy: 'maps' }))).not.toBe(asked);
        expect(galleryQuestion('all', search({ buy: 'map', scope: { excludedLenses: ['food'] } }))).not.toBe(asked);
    });
});

describe('unsoldBlocker', () => {
    it('names the part of the search only shops can answer', () => {
        const scope = EMPTY_SCOPE;
        expect(unsoldBlocker({ buy: 'coin', pay: ' ', scope })).toBeUndefined();
        expect(unsoldBlocker({ buy: '', pay: 'emerald', scope })).toBe('Only shops can answer a Paying search');
        expect(unsoldBlocker({ buy: '', pay: '', scope: { ...scope, shop: { owner: 'Ann' } } })).toBe('Only shops can answer a shop or owner');
        expect(unsoldBlocker({ buy: '', pay: '', scope: { ...scope, picture: { key: 'ab12', name: 'Sunset' } } })).toBe('Only shops can answer one picture\u2019s trades');
        expect(unsoldBlocker({ buy: '', pay: '', scope: { ...scope, filters: { ...scope.filters, dealsOnly: true } } })).toBe('Only shops can answer a filter on the trades');
    });
});

describe('stepOption', () => {
    const sizes = [{ value: 'small', label: 'S' }, { value: 'medium', label: 'M' }, { value: 'large', label: 'L' }] as const;

    it('steps through a control\'s options with the arrows, round from either end', () => {
        expect(stepOption(sizes, 2, press('ArrowRight'))?.value).toBe('small');
        expect(stepOption(sizes, 0, press('ArrowLeft'))?.value).toBe('large');
        expect(stepOption(sizes, 0, press('ArrowRight'))?.value).toBe('medium');
        expect(stepOption(sizes, -1, press('ArrowRight'))?.value).toBe('small');
        expect(stepOption(sizes, 0, press('Enter'))).toBeUndefined();
    });

    it('leaves a key with a modifier to the browser: Alt+← is Back, not the next option', () => {
        expect(stepOption(sizes, 1, press('ArrowLeft', { altKey: true }))).toBeUndefined();
        expect(stepOption(sizes, 1, press('ArrowRight', { ctrlKey: true }))).toBeUndefined();
    });
});

const shop = { x: 10, y: 64, z: 20, world: 'world' };
const otherShop = { x: -5, y: 70, z: 8, world: 'world_nether' };
const frame = { x: 300, y: 80, z: -40, world: 'overworld' };

describe('layerSpots', () => {
    const item = { key: 'egg', trades: [shop, otherShop, shop], places: [frame] };

    it('In shops draws an item once at each shop of the search that trades it', () => {
        expect(layerSpots(item, 'shops').map(spot => spot.key)).toEqual(['egg@shop:10,64,20,overworld', 'egg@shop:-5,70,8,the_nether']);
    });

    it('Placed draws it where it was placed, All at both', () => {
        expect(layerSpots(item, 'placed')).toEqual([{ ...frame, key: 'egg@placed:300,80,-40,overworld' }]);
        expect(layerSpots(item, 'all')).toHaveLength(3);
    });
});
