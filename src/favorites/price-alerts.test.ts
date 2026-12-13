import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { ALERTS } from '../constants/thresholds.js';
import { processTrade } from '../library.js';
import { createHiddenShopMatcher } from '../search/hidden-shops.js';
import type { AlertPriceState } from '../stores/alert-price-store.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { FavoriteItem } from './favorite-item.js';
import {
    type CheapestOffer,
    describeDrops,
    findCheapestOffers,
    formatAlertPrice,
    type PriceDrop,
    readOpenSearchUrl,
    selectPriceDrops,
} from './price-alerts.js';

interface Offer {
    readonly gives?: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly takes2?: readonly [number, string];
    readonly stock?: number;
    readonly owner?: string;
    readonly shopName?: string;
    readonly x?: number;
    /** Shulker box contents of the result, e.g. ['- 27x DIAMOND_BLOCK'] */
    readonly lore?: readonly string[];
}

function makeTrade({ gives = [1, 'ELYTRA'], takes, takes2, stock = 5, owner = 'Ann', shopName, x = 10, lore }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0], ...(lore && { lore: [...lore] }) },
            item1: { type: takes[1], name: '', amount: takes[0] },
            item2: takes2 ? { type: takes2[1], name: '', amount: takes2[0] } : undefined,
            stock,
        },
        { shopName, shopOwner: owner, location: `${x}.0, 64.0, 20.0`, world: 'World', recipes: [] },
        []
    );
}

const watch = (itemName = 'elytra', fields: Partial<FavoriteItem> = {}): FavoriteItem => ({ itemName, addedAt: 1, ...fields });

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

describe('findCheapestOffers', () => {
    test('finds the cheapest offer of a watched item per currency', () => {
        const trades = [
            makeTrade({ takes: [13, 'DIAMOND'] }),
            makeTrade({ takes: [11, 'DIAMOND'], shopName: 'Sky Shop', x: 30 }),
            makeTrade({ takes: [20, 'EMERALD'] }),
        ];
        const offers = findCheapestOffers(trades, [watch()], CONVERSIONS);
        expect(offers).toHaveLength(2);
        expect(offers[0]).toMatchObject({ key: 'elytra|diamond', itemName: 'Elytra', price: 11, currency: 'Diamond', shopName: 'Sky Shop', owner: 'Ann', x: 30, z: 20, world: 'World' });
        expect(offers[1]).toMatchObject({ key: 'elytra|emerald', price: 20 });
    });

    test('an offer in a shop the player hid never counts, so it cannot alert', () => {
        const trades = [makeTrade({ takes: [5, 'DIAMOND'], owner: 'Scam' }), makeTrade({ takes: [11, 'DIAMOND'], x: 30 })];
        const isHidden = createHiddenShopMatcher([{ kind: 'owner', owner: 'Scam' }]);
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS, isHidden)).toEqual([expect.objectContaining({ price: 11, owner: 'Ann' })]);
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS)[0]?.price).toBe(5);
    });

    test('a tie goes to the first offer', () => {
        const trades = [makeTrade({ takes: [11, 'DIAMOND'], x: 1 }), makeTrade({ takes: [11, 'DIAMOND'], x: 2 })];
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS)[0]?.x).toBe(1);
    });

    test('prices count in base units: 1 Diamond block for an Elytra is 9 Diamond', () => {
        const trades = [makeTrade({ takes: [10, 'DIAMOND'] }), makeTrade({ takes: [1, 'DIAMOND_BLOCK'] })];
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS)).toEqual([expect.objectContaining({ price: 9, currency: 'Diamond' })]);
    });

    test('the price is per unit of the item', () => {
        const trades = [makeTrade({ gives: [4, 'ELYTRA'], takes: [44, 'DIAMOND'] })];
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS)[0]?.price).toBe(11);
    });

    test('a block is priced per block, not per base unit: 1 Diamond block for 54 Emerald is 54', () => {
        const trades = [makeTrade({ gives: [1, 'DIAMOND_BLOCK'], takes: [54, 'EMERALD'] })];
        expect(findCheapestOffers(trades, [watch('diamond block')], CONVERSIONS)[0]).toMatchObject({ itemName: 'Diamond block', price: 54, currency: 'Emerald' });
    });

    test('a filled shulker box of blocks is priced per block, also for several boxes', () => {
        const oneBox = makeTrade({ gives: [1, 'SHULKER_BOX'], lore: ['- 27x DIAMOND_BLOCK'], takes: [270, 'EMERALD'] });
        const twoBoxes = makeTrade({ gives: [2, 'SHULKER_BOX'], lore: ['- 27x DIAMOND_BLOCK'], takes: [270, 'EMERALD'], x: 30 });
        expect(findCheapestOffers([oneBox], [watch('diamond block')], CONVERSIONS)[0]?.price).toBe(10);
        expect(findCheapestOffers([oneBox, twoBoxes], [watch('diamond block')], CONVERSIONS)[0]?.price).toBe(5);
    });

    test('an offer with a two-item cost has no price per unit and is ignored', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND'], takes2: [1, 'EMERALD'] })];
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS)).toEqual([]);
    });

    test('a sold-out offer is ignored; an admin shop is always in stock', () => {
        const soldOut = makeTrade({ takes: [5, 'DIAMOND'], stock: 0 });
        const admin = makeTrade({ takes: [6, 'DIAMOND'], stock: 0, owner: ADMIN_SHOP_OWNER, x: 99 });
        expect(findCheapestOffers([soldOut, admin], [watch()], CONVERSIONS).map(offer => offer.owner)).toEqual([ADMIN_SHOP_OWNER]);
    });

    test('an offer whose chest is full is ignored: it refuses payment (ADR-038)', () => {
        const full = { ...makeTrade({ takes: [5, 'DIAMOND'], owner: 'Larryy' }), chestFull: true };
        const open = makeTrade({ takes: [6, 'DIAMOND'], x: 99 });
        expect(findCheapestOffers([full, open], [watch()], CONVERSIONS).map(offer => offer.price)).toEqual([6]);
    });

    test('a renamed item is not the item it is named after: a dirt named "Elytra" never alerts', () => {
        const fake = makeTrade({ takes: [1, 'DIAMOND'] });
        const renamed = processTrade({ resultItem: { type: 'DIRT', name: 'Elytra', amount: 1 }, item1: fake.item1, stock: 5 }, { shopOwner: 'Scam', location: '10.0, 64.0, 20.0', world: 'World', recipes: [] }, []);
        expect(renamed.resultName).toBe('Elytra');
        expect(findCheapestOffers([renamed, makeTrade({ takes: [11, 'DIAMOND'], x: 30 })], [watch()], CONVERSIONS).map(offer => offer.owner)).toEqual(['Ann']);
    });

    test('items with alerts turned off and items not watched are ignored; alerts are on unless turned off', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND'] }), makeTrade({ gives: [1, 'BEACON'], takes: [1, 'DIAMOND'] })];
        expect(findCheapestOffers(trades, [watch('elytra', { alert: false })], CONVERSIONS)).toEqual([]);
        expect(findCheapestOffers(trades, [watch('elytra', { alert: true })], CONVERSIONS)).toHaveLength(1);
        expect(findCheapestOffers(trades, [watch()], CONVERSIONS).map(offer => offer.itemName)).toEqual(['Elytra']);
    });
});

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;

function offer(price: number, fields: Partial<CheapestOffer> = {}): CheapestOffer {
    return { key: 'elytra|diamond', itemName: 'Elytra', price, currency: 'Diamond', shopName: 'Sky Shop', x: 0, z: 0, world: 'World', ...fields };
}

/**
 * Run checks in a row, each with the given cheapest Elytra price (undefined: no offer)
 * @param checks - Time and cheapest price of each check
 * @returns The drops of each check, as [from, to]
 */
function runChecks(checks: readonly (readonly [number, number | undefined])[]): (readonly [number, number])[][] {
    let state: AlertPriceState = { prices: new Map() };
    const announced: (readonly [number, number])[][] = [];
    for (const [at, price] of checks) {
        const { drops, next } = selectPriceDrops(price === undefined ? [] : [offer(price)], state, at);
        announced.push(drops.map(drop => [drop.previousPrice, drop.price] as const));
        state = next;
    }
    return announced;
}

describe('selectPriceDrops', () => {
    test('the first price seen only sets the reference', () => {
        expect(runChecks([[T0, 13]])).toEqual([[]]);
    });

    test(`a drop of at least ${ALERTS.MIN_DROP_PCT}% alerts once, from the reference to the new price`, () => {
        expect(runChecks([[T0, 13], [T0 + HOUR, 11], [T0 + 2 * HOUR, 11]])).toEqual([[], [[13, 11]], []]);
        const { drops } = selectPriceDrops([offer(11)], { prices: new Map([['elytra|diamond', { price: 13, seenAt: T0 }]]) }, T0 + HOUR);
        expect(drops[0]?.dropPercent).toBeCloseTo(15.38, 2);
    });

    test('a smaller drop stays quiet, but small drops add up', () => {
        expect(runChecks([[T0, 100], [T0 + HOUR, 96], [T0 + 2 * HOUR, 95]])).toEqual([[], [], [[100, 95]]]);
    });

    test('a sell-out and restock within a day does not alert again', () => {
        expect(runChecks([[T0, 13], [T0 + HOUR, 11], [T0 + 2 * HOUR, 15], [T0 + 3 * HOUR, undefined], [T0 + 5 * HOUR, 11]])).toEqual([[], [[13, 11]], [], [], []]);
    });

    test('a dearer price becomes the reference after a day without the lower one', () => {
        const rebased = T0 + ALERTS.REBASE_MS;
        expect(runChecks([[T0, 11], [T0 + HOUR, 15], [rebased - 1, 15], [rebased, 15], [rebased + HOUR, 11]])).toEqual([[], [], [], [], [[15, 11]]]);
        expect(runChecks([[T0, 11], [T0 + HOUR, 15], [rebased - 1, 15], [rebased - 1 + HOUR, 11]])).toEqual([[], [], [], []]);
    });

    test('a drop while no tab was open alerts at the next check', () => {
        expect(runChecks([[T0, 13], [T0 + 72 * HOUR, 11]])).toEqual([[], [[13, 11]]]);
    });

    test('a pair without offers is forgotten after a day', () => {
        const first = selectPriceDrops([offer(13)], { prices: new Map() }, T0);
        expect(selectPriceDrops([], first.next, T0 + ALERTS.REBASE_MS - 1).next.prices.has('elytra|diamond')).toBe(true);
        expect(selectPriceDrops([], first.next, T0 + ALERTS.REBASE_MS).next.prices.size).toBe(0);
    });

    test('each currency has its own reference; the biggest drop comes first', () => {
        const emerald = (price: number): CheapestOffer => offer(price, { key: 'elytra|emerald', currency: 'Emerald' });
        const first = selectPriceDrops([offer(13), emerald(100)], { prices: new Map() }, T0);
        const { drops } = selectPriceDrops([offer(12), emerald(50)], first.next, T0 + HOUR);
        expect(drops.map(drop => [drop.currency, drop.previousPrice, drop.price])).toEqual([['Emerald', 100, 50], ['Diamond', 13, 12]]);
    });

    test('records the check time', () => {
        expect(selectPriceDrops([], { prices: new Map() }, T0).next.checkedAt).toBe(T0);
    });
});

function drop(fields: Partial<PriceDrop> = {}): PriceDrop {
    return { ...offer(11), previousPrice: 13, dropPercent: 15.38, ...fields };
}

describe('describeDrops', () => {
    test('one drop names the item, the percentage, both prices and the shop', () => {
        expect(describeDrops([drop()])).toEqual({
            message: '🔔 Elytra dropped 15% from 13 to 11 Diamond at Sky Shop',
            title: 'Elytra dropped 15%',
            body: 'From 13 to 11 Diamond at Sky Shop',
        });
    });

    test('without a shop name it names the owner, else the coordinates', () => {
        expect(describeDrops([drop({ shopName: undefined, owner: 'Ann' })]).body).toBe("From 13 to 11 Diamond at Ann's shop");
        expect(describeDrops([drop({ shopName: undefined, x: -5, z: 7 })]).body).toBe('From 13 to 11 Diamond at -5, 7');
    });

    test('several drops are counted, with the item names in the body', () => {
        const text = describeDrops([drop(), drop({ currency: 'Emerald' }), drop({ itemName: 'Beacon' })]);
        expect(text.message).toBe('🔔 3 watchlist price drops');
        expect(text.body).toBe('Elytra, Beacon');
    });

    test('long names are cut to the maximum length', () => {
        const text = describeDrops([drop({ shopName: 'S'.repeat(500) })]);
        for (const part of [text.message, text.title, text.body]) {
            expect(part.length).toBeLessThanOrEqual(ALERTS.MAX_TEXT_CHARS);
        }
        expect(text.message.endsWith('…')).toBe(true);
    });
});

describe('formatAlertPrice', () => {
    test.each([[11, '11'], [0.25, '0.25'], [1 / 3, '0.33'], [0.00125, '0.0013'], [1234.5, '1234.5']])('%d → %s', (price, text) => {
        expect(formatAlertPrice(price)).toBe(text);
    });
});

describe('readOpenSearchUrl', () => {
    const app = { origin: 'https://example.github.io', basePath: '/pvc-trades/' };

    test('returns the search URL of an open-search message for a page of the app', () => {
        const url = 'https://example.github.io/pvc-trades/?buy=elytra';
        expect(readOpenSearchUrl({ type: 'open-search', url }, app)).toBe(url);
    });

    test.each([
        ['another message', { type: 'SKIP_WAITING' }],
        ['another type', { type: 'other', url: 'https://example.github.io/pvc-trades/?buy=x' }],
        ['another site', { type: 'open-search', url: 'https://evil.example/pvc-trades/?buy=x' }],
        ['another path', { type: 'open-search', url: 'https://example.github.io/other/?buy=x' }],
        ['a script URL', { type: 'open-search', url: 'javascript:alert(1)' }],
        ['no URL', { type: 'open-search', url: 'not a url' }],
        ['no object', 'open-search'],
    ])('ignores %s', (_case, data) => {
        expect(readOpenSearchUrl(data, app)).toBeUndefined();
    });
});
