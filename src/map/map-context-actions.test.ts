import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { buildMapCopyActions, formatCursorCoords, targetFromResultShop } from './map-context-actions.js';
import type { ResultShop } from './result-shops.js';

function makeTrade(overrides: Partial<Trade> = {}): Trade {
    return {
        ...createTrade(1, 2, 'Diamond', 5),
        shopName: 'Diamond Palace',
        shopOwner: 'Alice',
        world: 'World',
        x: 120,
        y: 64,
        z: -300,
        ...overrides,
    };
}

function makeShop(overrides: Partial<ResultShop> = {}): ResultShop {
    return {
        x: 120,
        y: 64,
        z: -300,
        world: 'World',
        shopName: 'Diamond Palace',
        shopOwner: 'Alice',
        results: [],
        best: undefined,
        kind: 'player',
        ...overrides,
    };
}

describe('formatCursorCoords', () => {
    test('formats rounded overworld and nether coordinates', () => {
        expect(formatCursorCoords('overworld', 120.4, -340.6)).toBe('Overworld: 120, -341');
        expect(formatCursorCoords('the_nether', -15.2, 42.8)).toBe('Nether: -15, 43');
    });
});

describe('targetFromResultShop', () => {
    test('classifies picture, collectable, generic place, and shop markers', () => {
        expect(targetFromResultShop(makeShop({ kind: 'place', noun: ['picture', 'pictures'], shopName: 'Sunset' }))).toEqual({
            kind: 'art', title: 'Sunset', x: 120, y: 64, z: -300, world: 'World',
        });
        expect(targetFromResultShop(makeShop({ kind: 'place', noun: ['collectable', 'collectables'], shopName: 'Dragon Egg' }))).toEqual({
            kind: 'collectable', title: 'Dragon Egg', x: 120, y: 64, z: -300, world: 'World',
        });
        expect(targetFromResultShop(makeShop({ kind: 'place', shopName: 'Mystery Spot' }))).toEqual({
            kind: 'place', title: 'Mystery Spot', x: 120, y: 64, z: -300, world: 'World',
        });
        const shop = makeShop();
        expect(targetFromResultShop(shop)).toEqual({ kind: 'shop', shop });
    });
});

describe('buildMapCopyActions', () => {
    test('offers 2D location copy for empty ground', () => {
        expect(buildMapCopyActions({ kind: 'ground', x: 12.6, z: -45.2, world: 'overworld' })).toEqual([
            { kind: 'location', icon: 'pin', caption: 'Location', label: 'Copy location', text: '13 -45' },
        ]);
    });

    test('offers shop location, chat and advert when shop has matching results', () => {
        const trade = makeTrade();
        const shop = makeShop({
            results: [{ trade, displayName: 'Diamond', displayAmount: 1, matchResult: true, matchCost: false }],
        });
        const actions = buildMapCopyActions({ kind: 'shop', shop });
        expect(actions.map(action => action.label)).toEqual(['Copy shop location', 'Copy chat message', 'Copy advertisement']);
        expect(actions[0]?.text).toBe('120 64 -300');
        expect(actions[1]?.text).toContain('Alice sells 1 Diamond for 2 Emerald at 120, 64, -300');
        expect(actions[2]?.text).toContain('**Selling:**');
    });

    test('offers shop location and shop summary when shop has no matching results', () => {
        const actions = buildMapCopyActions({ kind: 'shop', shop: makeShop({ world: 'World_nether' }) });
        expect(actions.map(action => action.label)).toEqual(['Copy shop location', 'Copy shop']);
        expect(actions[0]?.text).toBe('120 64 -300');
        expect(actions[1]?.text).toBe('Diamond Palace by Alice at 120, 64, -300 in the Nether');
    });

    test('offers art location and art details for map art', () => {
        const actions = buildMapCopyActions({ kind: 'art', title: 'Chess', x: 13, y: 79, z: -96, world: 'the_nether' });
        expect(actions.map(action => action.label)).toEqual(['Copy art location', 'Copy art']);
        expect(actions[0]?.text).toBe('13 79 -96');
        expect(actions[1]?.text).toBe('Chess at 13, 79, -96 in the Nether');
    });

    test('offers collectable location and details for collectables', () => {
        const actions = buildMapCopyActions({ kind: 'collectable', title: 'Nerchius Poop', x: 10, y: 65, z: 20, world: 'overworld' });
        expect(actions.map(action => action.label)).toEqual(['Copy collectable location', 'Copy collectable']);
        expect(actions[0]?.text).toBe('10 65 20');
        expect(actions[1]?.text).toBe('Nerchius Poop at 10, 65, 20');
    });

    test('offers player location and details with rounded coordinates', () => {
        const actions = buildMapCopyActions({ kind: 'player', name: 'Alice', x: 50.4, y: 64.9, z: -12.2, world: 'overworld' });
        expect(actions.map(action => action.label)).toEqual(['Copy player location', 'Copy player']);
        expect(actions[0]?.text).toBe('50 65 -12');
        expect(actions[1]?.text).toBe('Alice at 50, 65, -12');
    });
});
