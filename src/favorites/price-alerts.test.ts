import { beforeAll, describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER, ALERTS } from '../constants.js';
import { processTrade } from '../library.js';
import type { AlertSeenState } from '../stores/alert-seen-store.js';
import { blockConversionsStore } from '../stores/index.js';
import type { DeviationResult, FavoriteItem, Trade } from '../types.js';
import {
    type AlertMatch,
    collectAlertCurrencies,
    describeAlerts,
    findAlertMatches,
    formatAlertPrice,
    isAlerting,
    readOpenSearchUrl,
    selectNewAlerts,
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

const elytraAlert = (fields: Partial<FavoriteItem> = {}): FavoriteItem => ({
    itemName: 'elytra',
    addedAt: 1,
    alert: true,
    targetPrice: { amount: 12, currency: 'diamond' },
    ...fields,
});

const diamondBlockAlert = (amount: number): FavoriteItem[] => [elytraAlert({ itemName: 'diamond block', targetPrice: { amount, currency: 'emerald' } })];

const noDeviation = (): undefined => undefined;

function deviationOf(percent: number, basis: DeviationResult['basis'] = 'same-currency'): () => DeviationResult {
    const text = `${basis === 'cross-currency' ? '≈' : ''}−${Math.abs(percent)}%`;
    return () => ({ percent, basis, text, ratio: 1 + percent / 100, isGood: percent < 0 });
}

beforeAll(() => {
    blockConversionsStore._setConversions({ 'diamond block': { base: 'diamond', multiplier: 9 } });
});

describe('findAlertMatches', () => {
    test('an offer at or below the target price matches', () => {
        const trades = [makeTrade({ takes: [11, 'DIAMOND'], shopName: 'Sky Shop' }), makeTrade({ takes: [12, 'DIAMOND'], x: 30 })];
        const matches = findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation });
        expect(matches).toHaveLength(2);
        expect(matches[0]).toMatchObject({ itemName: 'Elytra', reason: 'target', price: 11, currency: 'Diamond', shopName: 'Sky Shop', owner: 'Ann', x: 10, z: 20, world: 'World' });
        expect(matches[0]?.key).toMatch(/\|target$/);
    });

    test('an offer above the target price does not match', () => {
        const trades = [makeTrade({ takes: [13, 'DIAMOND'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation })).toEqual([]);
    });

    test('prices count in base units: 1 Diamond block for an Elytra is 9 Diamond', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND_BLOCK'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation })[0]).toMatchObject({ price: 9, currency: 'Diamond' });
    });

    test('the price is per unit of the item', () => {
        const trades = [makeTrade({ gives: [4, 'ELYTRA'], takes: [44, 'DIAMOND'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation })[0]?.price).toBe(11);
    });

    test('a block is priced per block, not per base unit: 1 Diamond block for 54 Emerald is 54', () => {
        const trades = [makeTrade({ gives: [1, 'DIAMOND_BLOCK'], takes: [54, 'EMERALD'] })];
        expect(findAlertMatches({ trades, favorites: diamondBlockAlert(50), getDeviation: noDeviation })).toEqual([]);
        expect(findAlertMatches({ trades, favorites: diamondBlockAlert(54), getDeviation: noDeviation })[0]).toMatchObject({ itemName: 'Diamond block', price: 54, currency: 'Emerald' });
    });

    test('a filled shulker box of blocks is priced per block, also for several boxes', () => {
        const blockAlert = diamondBlockAlert(10);
        const oneBox = makeTrade({ gives: [1, 'SHULKER_BOX'], lore: ['- 27x DIAMOND_BLOCK'], takes: [270, 'EMERALD'] });
        const twoBoxes = makeTrade({ gives: [2, 'SHULKER_BOX'], lore: ['- 27x DIAMOND_BLOCK'], takes: [270, 'EMERALD'], x: 30 });
        expect(findAlertMatches({ trades: [oneBox, twoBoxes], favorites: blockAlert, getDeviation: noDeviation }).map(match => match.price)).toEqual([10, 5]);
    });

    test('nothing matches with alerts on but neither a target price nor a threshold', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert({ targetPrice: undefined })], getDeviation: deviationOf(-90) })).toEqual([]);
        expect(isAlerting(elytraAlert({ targetPrice: undefined }))).toBe(false);
        expect(isAlerting(elytraAlert({ targetPrice: undefined, maxDeviation: -25 }))).toBe(true);
        expect(isAlerting(elytraAlert({ alert: false }))).toBe(false);
        expect(isAlerting(elytraAlert())).toBe(true);
    });

    test('an offer in another currency is ignored', () => {
        const trades = [makeTrade({ takes: [1, 'EMERALD'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation })).toEqual([]);
    });

    test('an offer with a two-item cost has no price per unit and is ignored', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND'], takes2: [1, 'EMERALD'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: deviationOf(-90) })).toEqual([]);
    });

    test('a sold-out offer is ignored; an admin shop is always in stock', () => {
        const soldOut = makeTrade({ takes: [5, 'DIAMOND'], stock: 0 });
        const admin = makeTrade({ takes: [5, 'DIAMOND'], stock: 0, owner: ADMIN_SHOP_OWNER, x: 99 });
        const matches = findAlertMatches({ trades: [soldOut, admin], favorites: [elytraAlert()], getDeviation: noDeviation });
        expect(matches.map(match => match.owner)).toEqual([ADMIN_SHOP_OWNER]);
    });

    test('nothing matches while alerts are off, even with a target or threshold set', () => {
        const trades = [makeTrade({ takes: [1, 'DIAMOND'] })];
        const favorites = [elytraAlert({ alert: undefined, maxDeviation: -10 }), elytraAlert({ itemName: 'beacon', alert: false })];
        expect(findAlertMatches({ trades, favorites, getDeviation: deviationOf(-50) })).toEqual([]);
    });

    test('other items do not match', () => {
        const trades = [makeTrade({ gives: [1, 'BEACON'], takes: [1, 'DIAMOND'] })];
        expect(findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation })).toEqual([]);
    });

    test('a deal threshold matches same-currency deviations at or below it', () => {
        const trades = [makeTrade({ takes: [20, 'EMERALD'] })];
        const favorites = [elytraAlert({ targetPrice: undefined, maxDeviation: -25 })];
        expect(findAlertMatches({ trades, favorites, getDeviation: deviationOf(-25) })[0]).toMatchObject({ reason: 'deal', deviationText: '−25%', price: 20, currency: 'Emerald' });
        expect(findAlertMatches({ trades, favorites, getDeviation: deviationOf(-24) })).toEqual([]);
    });

    test('estimates across currencies never trigger a deal alert', () => {
        const trades = [makeTrade({ takes: [20, 'EMERALD'] })];
        const favorites = [elytraAlert({ targetPrice: undefined, maxDeviation: -25 })];
        expect(findAlertMatches({ trades, favorites, getDeviation: deviationOf(-90, 'cross-currency') })).toEqual([]);
    });

    test('an offer meeting both the target and the threshold matches once, by target', () => {
        const trades = [makeTrade({ takes: [5, 'DIAMOND'] })];
        const matches = findAlertMatches({ trades, favorites: [elytraAlert({ maxDeviation: -25 })], getDeviation: deviationOf(-60) });
        expect(matches.map(match => match.reason)).toEqual(['target']);
        expect(matches[0]?.deviationText).toBe('−60%');
    });

    test('offers at different prices have different keys', () => {
        const trades = [makeTrade({ takes: [5, 'DIAMOND'] }), makeTrade({ takes: [6, 'DIAMOND'] })];
        const [first, second] = findAlertMatches({ trades, favorites: [elytraAlert()], getDeviation: noDeviation });
        expect(first?.key).not.toBe(second?.key);
    });
});

function match(key: string): AlertMatch {
    return { key, itemName: 'Elytra', reason: 'target', price: 11, currency: 'Diamond', x: 0, z: 0, world: 'World' };
}

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;

/**
 * Run checks in a row, each with the given keys matching
 * @param checks - Time and matching keys of each check
 * @returns Keys announced by each check
 */
function runChecks(checks: readonly (readonly [number, readonly string[]])[]): string[][] {
    let state: AlertSeenState = { seen: new Map() };
    const announced: string[][] = [];
    for (const [at, keys] of checks) {
        const { fresh, next } = selectNewAlerts(keys.map(key => match(key)), state, at);
        announced.push(fresh.map(alert => alert.key));
        state = next;
    }
    return announced;
}

describe('selectNewAlerts', () => {
    test('a new match is announced once while it keeps matching', () => {
        expect(runChecks([[T0, ['a']], [T0 + HOUR, ['a']], [T0 + 10 * HOUR, ['a']]])).toEqual([['a'], [], []]);
    });

    test('a match the previous check announced stays quiet after a long gap without checks', () => {
        expect(runChecks([[T0, ['a']], [T0 + 30 * HOUR, ['a']]])).toEqual([['a'], []]);
    });

    test('sold out and restocked within the re-arm time does not alert again', () => {
        expect(runChecks([[T0, ['a']], [T0 + HOUR, []], [T0 + 2 * HOUR, ['a']]])).toEqual([['a'], [], []]);
    });

    test('an offer that went away and comes back after the re-arm time alerts again', () => {
        expect(runChecks([[T0, ['a']], [T0 + HOUR, []], [T0 + ALERTS.REARM_MS, ['a']]])).toEqual([['a'], [], ['a']]);
    });

    test('a key gone longer than the re-arm time is forgotten', () => {
        const first = selectNewAlerts([match('a')], { seen: new Map() }, T0);
        const later = selectNewAlerts([], first.next, T0 + ALERTS.REARM_MS);
        expect([...later.next.seen.keys()]).toEqual([]);
        const sooner = selectNewAlerts([], first.next, T0 + ALERTS.REARM_MS - 1);
        expect([...sooner.next.seen]).toEqual([['a', T0]]);
    });

    test('duplicate matches in one check are announced once', () => {
        expect(runChecks([[T0, ['a', 'a', 'b']]])).toEqual([['a', 'b']]);
    });

    test('records the check time', () => {
        expect(selectNewAlerts([], { seen: new Map() }, T0).next.checkedAt).toBe(T0);
    });

    test(`keeps at most ${ALERTS.MAX_SEEN} keys, dropping the oldest`, () => {
        const old = new Map(Array.from({ length: ALERTS.MAX_SEEN }, (_, index) => [`old-${index}`, T0 + index] as const));
        const { next } = selectNewAlerts([match('new')], { checkedAt: T0 + ALERTS.MAX_SEEN, seen: old }, T0 + HOUR);
        expect(next.seen.size).toBe(ALERTS.MAX_SEEN);
        expect(next.seen.has('new')).toBe(true);
        expect(next.seen.has('old-0')).toBe(false);
        expect(next.seen.has(`old-${ALERTS.MAX_SEEN - 1}`)).toBe(true);
    });
});

describe('describeAlerts', () => {
    test('one alert names the item, price, shop and deviation', () => {
        const text = describeAlerts([{ ...match('a'), shopName: 'Sky Shop', deviationText: '−20%' }]);
        expect(text).toEqual({
            message: '🔔 Elytra for 11 Diamond at Sky Shop (−20%)',
            title: 'Price alert: Elytra',
            body: '11 Diamond at Sky Shop (−20%)',
        });
    });

    test('without a shop name it names the owner, else the coordinates', () => {
        expect(describeAlerts([{ ...match('a'), owner: 'Ann' }]).body).toBe("11 Diamond at Ann's shop");
        expect(describeAlerts([{ ...match('a'), x: -5, z: 7 }]).body).toBe('11 Diamond at -5, 7');
    });

    test('several alerts are counted, with the item names in the body', () => {
        const text = describeAlerts([match('a'), match('b'), { ...match('c'), itemName: 'Beacon' }]);
        expect(text.message).toBe('🔔 3 watchlist deals');
        expect(text.body).toBe('Elytra, Beacon');
    });

    test('long names are cut to the maximum length', () => {
        const text = describeAlerts([{ ...match('a'), shopName: 'S'.repeat(500) }]);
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

describe('collectAlertCurrencies', () => {
    test('lists the currencies an item is sold for, most offers first, in base units', () => {
        const trades = [
            makeTrade({ takes: [1, 'EMERALD'] }),
            makeTrade({ takes: [1, 'DIAMOND'] }),
            makeTrade({ takes: [1, 'DIAMOND_BLOCK'] }),
            makeTrade({ gives: [1, 'BEACON'], takes: [1, 'GOLD_INGOT'] }),
            makeTrade({ takes: [1, 'DIAMOND'], takes2: [1, 'EMERALD'] }),
        ];
        expect(collectAlertCurrencies(trades, 'elytra')).toEqual(['diamond', 'emerald']);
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