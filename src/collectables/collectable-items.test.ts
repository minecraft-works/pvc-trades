import { describe, expect, test } from 'vitest';

import type { SeenCollectable } from '../contracts/collectables.js';
import type { Item, Trade } from '../types.js';
import { findCollectables, restoreMapped } from './collectable-items.js';

const EMERALD: Item = { type: 'EMERALD', name: '', amount: 1 };

/** An offer to build a trade from */
interface Offer {
    readonly gives: Item;
    readonly takes?: Item;
    readonly x?: number;
    readonly stock?: number;
    readonly chestFull?: boolean;
}

function makeTrade({ gives, takes = EMERALD, x = 1, stock = 5, chestFull }: Offer): Trade {
    return {
        x, stock, chestFull, y: 64, z: 0, world: 'world', displayStock: stock,
        item1: takes, resultItem: gives,
        resultText: '', costText: '', loreText: '', shulkerItems: undefined,
        resultName: gives.name || gives.type, resultAmount: gives.amount, costName: takes.name || takes.type,
    };
}

const poop: Item = { type: 'BROWN_DYE', name: 'Nerchius Poop', amount: 1, lore: ['\u00A75Pray to our only lord N\u00A75\u00A7ke\u00A75rchius'], enchant: { 'minecraft:vanishing_curse': 1 } };
const ticket: Item = { type: 'PAPER', name: 'Skip the Queue Ticket ID104', amount: 1, enchant: { 'minecraft:infinity': 69 } };

const star = (level: number): Item => ({ type: 'NETHER_STAR', name: '', amount: 1, enchant: { 'minecraft:fire_aspect': level } });
const numbered = (serial: string): Item => ({ ...ticket, name: `Skip the Queue Ticket ${serial}` });

describe('findCollectables', () => {
    test('one collectable per type and name, with who sells it and who takes it, tradable first', () => {
        const full = makeTrade({ gives: poop, x: 1, chestFull: true });
        const open = makeTrade({ gives: { ...poop, lore: [] }, x: 2 });
        const openToo = makeTrade({ gives: { ...poop, lore: [] }, x: 4 });
        const payWith = makeTrade({ gives: { type: 'DIAMOND', name: '', amount: 3 }, takes: poop, x: 3 });
        const [found, ...rest] = findCollectables([full, open, openToo, payWith]);
        expect(rest).toEqual([]);
        expect(found).toMatchObject({ name: 'Nerchius Poop', group: 'other', variants: 2, reasons: ['lore', 'glint'] });
        expect(found?.sold).toEqual([open, openToo, full]);
        expect(found?.wanted).toEqual([payWith]);
        // The stack with lore is drawn, though more shops list it without
        expect(found?.item.lore).toEqual(poop.lore);
    });

    test('each is in the page\'s group that has it; the most traded comes first', () => {
        const certificate: Item = { type: 'BOOK', name: 'Playtime Certificate', amount: 1, lore: ['This is a certificate that'] };
        const votes: Item = { type: 'DIAMOND', name: '50 Votes Certificate', amount: 1, lore: ['Thank you for voting'] };
        const coin: Item = { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, lore: ['BareBones Coin'] };
        const claim: Item = { type: 'COAL_ORE', name: 'Standard Protection Block', amount: 1, lore: ['Will protect 32x32 blocks.'] };
        const helmet: Item = { type: 'NETHERITE_HELMET', name: 'Revenge', amount: 1, lore: ['Part of a set'] };
        const egg: Item = { type: 'COW_SPAWN_EGG', name: 'Vacca', amount: 1, lore: ['[UNLOCKED]'] };
        const trades = [
            makeTrade({ gives: claim }), makeTrade({ gives: helmet }), makeTrade({ gives: egg }), makeTrade({ gives: coin }), makeTrade({ gives: votes }),
            makeTrade({ gives: certificate, x: 1 }), makeTrade({ gives: certificate, x: 2 }),
        ];
        expect(findCollectables(trades).map(found => [found.name, found.group])).toEqual([
            ['Playtime Certificate', 'playtime'], ['50 Votes Certificate', 'vouchers'], ['BB Coin', 'community'], ['Revenge', 'wearables'],
            ['Standard Protection Block', 'claims'], ['Vacca', 'eggs'],
        ]);
    });

    test('an unnamed item is named for its type and told apart by its enchantments; the search text holds name, lore and type', () => {
        const found = findCollectables([makeTrade({ gives: star(3) }), makeTrade({ gives: star(4) }), makeTrade({ gives: poop })]);
        expect(found.map(item => item.name)).toEqual(['Nerchius Poop', 'Nether star', 'Nether star']);
        expect(found[1]?.overMax).toEqual([['fire_aspect', 3]]);
        expect(found[0]?.searchText).toBe('nerchius poop pray to our only lord nerchius brown dye');
    });

    test('numbered vouchers are one collectable, each number a variant', () => {
        const found = findCollectables([makeTrade({ gives: numbered('ID104') }), makeTrade({ gives: numbered('ID#002') }), makeTrade({ gives: numbered('ID104'), x: 2 })]);
        expect(found.map(item => [item.name, item.variants, item.sold.length])).toEqual([['Skip the Queue Ticket', 2, 3]]);
    });

    test('what the game mods saw joins the traded item, or is a collectable of its own; its places newest first, each once', () => {
        const here = { x: 1, y: 64, z: 2, world: 'overworld' } as const;
        const there = { x: 9, y: 70, z: 9, world: 'the_nether' } as const;
        const seen = (name: string, first: number, last: number, places: readonly (typeof here | typeof there)[]): SeenCollectable => ({
            name, first, last, type: 'BROWN_DYE', lore: [...(poop.lore ?? [])], enchant: { ...poop.enchant }, effects: [], places: [...places],
        });
        const plain = { type: 'DIRT', name: 'Just dirt', lore: [], enchant: {}, effects: [], first: 1, last: 1, places: [] };
        const found = findCollectables([makeTrade({ gives: { ...poop, name: '\u00A76Nerchius Poop' } })], {
            seen: [seen('Nerchius Poop', 50, 1, [here]), seen('nerchius poop', 20, 2, [there, here]), seen('Golden Poop', 80, 3, []), plain],
        });
        expect(found.map(item => [item.name, item.sold.length, item.seenInGame, item.first, item.places])).toEqual([
            ['Nerchius Poop', 1, true, 20, [there, here]],
            ['Golden Poop', 0, true, 80, []],
        ]);
        expect(findCollectables([makeTrade({ gives: poop })])[0]).toMatchObject({ seenInGame: false, first: 0, places: [] });
    });

    test('an item the mapping rules gave a type of its own is the game\'s item again', () => {
        const rules = [
            { item: 'BOOK', originalName: 'Playtime Certificate', customName: 'PLAYTIME_CERTIFICATE' },
            { item: 'BOOK', originalName: 'Supporter Rank Voucher', customName: 'DONOR_VOUCHER' },
            { item: 'BOOK', originalName: '30 Days Donor Voucher', customName: 'DONOR_VOUCHER' },
        ];
        const restore = restoreMapped(rules);
        const mapped: Item = { type: 'PLAYTIME_CERTIFICATE', name: '', amount: 1, lore: ['This is a certificate that'] };
        expect(restore(mapped)).toEqual({ ...mapped, type: 'BOOK', name: 'Playtime Certificate' });
        // The first rule of a type wins; a named item or another type stays as it is
        expect(restore({ type: 'DONOR_VOUCHER', name: '', amount: 1 }).name).toBe('Supporter Rank Voucher');
        expect(restore({ type: 'PLAYTIME_CERTIFICATE', name: 'Fake', amount: 1 }).type).toBe('PLAYTIME_CERTIFICATE');
        expect(restore(EMERALD)).toBe(EMERALD);
        expect(findCollectables([makeTrade({ gives: mapped })], { restore }).map(found => [found.name,         found.item.type, found.group])).toEqual([
                    ['Playtime Certificate', 'BOOK', 'playtime'],
        ]);
    });

    test('its trades are searched by the name the trades know it by: sold, else taken, with stock', () => {
        const restore = restoreMapped([{ item: 'DIAMOND', originalName: '50 Votes Certificate', customName: 'VOTE_DIAMOND' }]);
        const vote: Item = { type: 'VOTE_DIAMOND', name: '', amount: 1, lore: ['Thank you for voting'] };
        const takes = makeTrade({ gives: EMERALD, takes: vote });
        expect(findCollectables([takes], { restore })[0]?.tradeSearch).toEqual({ side: 'pay', name: 'Vote diamond', count: 1 });
        // Sold, counting the trades with stock (the search lists no other); none in stock goes to those that take it
        // The pipeline names a mapped item for its type's name
        const sell = (offer: Omit<Offer, 'gives'>): Trade => ({ ...makeTrade({ ...offer, gives: vote }), resultName: 'Vote diamond' });
        const sold = [sell({}), sell({ x: 2, stock: 0 })];
        expect(findCollectables([takes, ...sold], { restore })[0]?.tradeSearch).toEqual({ side: 'buy', name: 'Vote diamond', count: 1 });
        expect(findCollectables([takes, sell({ stock: 0 })], { restore })[0]?.tradeSearch).toMatchObject({ side: 'pay' });
        expect(findCollectables([sell({ stock: 0 })], { restore })[0]?.tradeSearch).toBeUndefined();
        // The search lists every item the trades call by that name: a plain one without lore too
        const plain = makeTrade({ gives: EMERALD, takes: { type: 'VOTE_DIAMOND', name: '', amount: 1 }, x: 7 });
        expect(findCollectables([takes, plain], { restore })[0]?.tradeSearch).toEqual({ side: 'pay', name: 'Vote diamond', count: 2 });
        expect(findCollectables([], { seen: [{ type: 'DIRT', name: 'Golden Poop', lore: ['Shiny'], enchant: {}, effects: [], first: 1, last: 1, places: [] }] })[0]?.tradeSearch).toBeUndefined();
    });

    test('a known type nobody trades or saw is listed as it is; one traded or seen is not listed twice', () => {
        const [egg] = findCollectables([], { known: ['DRAGON_EGG'] });
        expect(egg).toMatchObject({ name: 'Dragon egg', reasons: ['rare'], sold: [], wanted: [], seenInGame: false, places: [] });
        const traded = findCollectables([makeTrade({ gives: { type: 'DRAGON_EGG', name: '', amount: 1 } })], { known: ['DRAGON_EGG'] });
        expect(traded.map(found => found.sold.length)).toEqual([1]);
    });

    test('vote potions with custom effects are grouped in Vote Potions and searchable by effect', () => {
        const effects = [
            { id: 'minecraft:instant_damage', amplifier: 2, duration: 220 },
            { id: 'minecraft:jump_boost', amplifier: 252, duration: 80 },
        ];
        const [potion] = findCollectables([], {
            seen: [{ effects, type: 'LINGERING_POTION', name: 'Dose of Rotten Cats', lore: [], enchant: {}, first: 1, last: 2, places: [] }],
        });
        expect(potion).toMatchObject({ effects, name: 'Dose of Rotten Cats', group: 'potions', reasons: ['effects'] });
        expect(potion?.searchText).toContain('instant damage iii');
        expect(potion?.searchText).toContain('jump boost 253');
    });
});
