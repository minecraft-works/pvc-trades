import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { bookmarkDraftFromTarget, buildMapCopyActions, formatCursorCoords, formatDualCursorCoords, isWithinHitRadius, SELECTED_HIT_RADIUS_PX, targetFromResultShop } from './map-context-actions.js';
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

describe('formatDualCursorCoords', () => {
    test('formats both Overworld and Nether 2D coordinates from either world', () => {
        expect(formatDualCursorCoords('overworld', 800, -400)).toBe('Overworld: 800, -400 · Nether: 100, -50');
        expect(formatDualCursorCoords('the_nether', 100, -50)).toBe('Overworld: 800, -400 · Nether: 100, -50');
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
    test('offers both Overworld and Nether 2D location copy for empty ground', () => {
        expect(buildMapCopyActions({ kind: 'ground', x: 80, z: -160, world: 'overworld' })).toEqual([
            { kind: 'overworld location', icon: 'worldOverworld', caption: 'Overworld', label: 'Copy Overworld location', text: '80 -160' },
            { kind: 'nether location', icon: 'worldNether', caption: 'Nether', label: 'Copy Nether location', text: '10 -20' },
        ]);
        expect(buildMapCopyActions({ kind: 'ground', x: 10, z: -20, world: 'the_nether' })).toEqual([
            { kind: 'overworld location', icon: 'worldOverworld', caption: 'Overworld', label: 'Copy Overworld location', text: '80 -160' },
            { kind: 'nether location', icon: 'worldNether', caption: 'Nether', label: 'Copy Nether location', text: '10 -20' },
        ]);
        expect(buildMapCopyActions({ kind: 'ground', x: 12.6, z: -45.2, world: 'the_end' })).toEqual([
            { kind: 'location', icon: 'pin', caption: 'Location', label: 'Copy location', text: '13 -45' },
        ]);
    });

    test('offers shop location, Nether location, chat and advert when shop has matching results', () => {
        const trade = makeTrade();
        const shop = makeShop({
            results: [{ trade, displayName: 'Diamond', displayAmount: 1, matchResult: true, matchCost: false }],
        });
        const actions = buildMapCopyActions({ kind: 'shop', shop });
        expect(actions.map(action => action.label)).toEqual(['Copy shop location', 'Copy Nether location', 'Copy chat message', 'Copy advertisement']);
        expect(actions[0]?.text).toBe('120 64 -300');
        expect(actions[1]?.text).toBe('15 -37');
        expect(actions[2]?.text).toContain('Alice sells 1 Diamond for 2 Emerald at 120, 64, -300');
        expect(actions[3]?.text).toContain('**Selling:**');
    });

    test('offers shop location, Overworld location and shop summary for a Nether shop without results', () => {
        const actions = buildMapCopyActions({ kind: 'shop', shop: makeShop({ world: 'World_nether' }) });
        expect(actions.map(action => action.label)).toEqual(['Copy shop location', 'Copy Overworld location', 'Copy shop']);
        expect(actions[0]?.text).toBe('120 64 -300');
        expect(actions[1]?.text).toBe('960 -2400');
        expect(actions[2]?.text).toBe('Diamond Palace by Alice at 120, 64, -300 in the Nether');
    });

    test('offers art location, Overworld location and art details for Nether map art', () => {
        const actions = buildMapCopyActions({ kind: 'art', title: 'Chess', x: 13, y: 79, z: -96, world: 'the_nether' });
        expect(actions.map(action => action.label)).toEqual(['Copy art location', 'Copy Overworld location', 'Copy art']);
        expect(actions[0]?.text).toBe('13 79 -96');
        expect(actions[1]?.text).toBe('104 -768');
        expect(actions[2]?.text).toBe('Chess at 13, 79, -96 in the Nether');
    });

    test('offers collectable location, Nether location and details for Overworld collectables', () => {
        const actions = buildMapCopyActions({ kind: 'collectable', title: 'Nerchius Poop', x: 10, y: 65, z: 20, world: 'overworld' });
        expect(actions.map(action => action.label)).toEqual(['Copy collectable location', 'Copy Nether location', 'Copy collectable']);
        expect(actions[0]?.text).toBe('10 65 20');
        expect(actions[1]?.text).toBe('1 3');
        expect(actions[2]?.text).toBe('Nerchius Poop at 10, 65, 20');
    });

    test('offers player location, Nether location and details with rounded coordinates', () => {
        const actions = buildMapCopyActions({ kind: 'player', name: 'Alice', x: 50.4, y: 64.9, z: -12.2, world: 'overworld' });
        expect(actions.map(action => action.label)).toEqual(['Copy player location', 'Copy Nether location', 'Copy player']);
        expect(actions[0]?.text).toBe('50 65 -12');
        expect(actions[1]?.text).toBe('6 -2');
        expect(actions[2]?.text).toBe('Alice at 50, 65, -12');
    });

    test('offers bookmark location and counterpart world coordinates', () => {
        const actions = buildMapCopyActions({
            kind: 'bookmark',
            bookmark: { id: 'b1', x: 800, y: 64, z: -160, color: '#ff00ff', world: 'overworld', label: 'Base', addedAt: 0 },
        });
        expect(actions.map(action => action.label)).toEqual(['Copy bookmark location', 'Copy Nether location']);
        expect(actions[0]?.text).toBe('800 64 -160');
        expect(actions[1]?.text).toBe('100 -20');
    });
});

describe('bookmarkDraftFromTarget', () => {
    test('extracts x, z, world without y for ground clicks', () => {
        expect(bookmarkDraftFromTarget({ kind: 'ground', x: 120.4, z: -340.6, world: 'World_nether' }))
            .toEqual({ x: 120, z: -341, world: 'the_nether' });
    });

    test('includes y and label for shops, places and players, and omits existing bookmarks', () => {
        expect(bookmarkDraftFromTarget({ kind: 'shop', shop: makeShop() }))
            .toEqual({ x: 120, y: 64, z: -300, world: 'overworld', label: 'Diamond Palace' });
        expect(bookmarkDraftFromTarget({ kind: 'player', name: 'Alice', x: 10.4, y: 70.6, z: -5.2, world: 'overworld' }))
            .toEqual({ x: 10, y: 71, z: -5, world: 'overworld', label: 'Alice' });
        expect(bookmarkDraftFromTarget({
            kind: 'bookmark',
            bookmark: { id: 'b1', x: 800, y: 64, z: -160, color: '#ff00ff', world: 'overworld', label: 'Base', addedAt: 0 },
        })).toBeUndefined();
    });
});

describe('isWithinHitRadius', () => {
    test('accepts points within the forgiving hit radius and rejects farther points', () => {
        expect(isWithinHitRadius({ x: 100, y: 100 }, { x: 100 + SELECTED_HIT_RADIUS_PX, y: 100 })).toBe(true);
        expect(isWithinHitRadius({ x: 100, y: 100 }, { x: 120, y: 120 })).toBe(true);
        expect(isWithinHitRadius({ x: 100, y: 100 }, { x: 160, y: 100 })).toBe(false);
    });
});
