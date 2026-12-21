/**
 * Unit tests for the results map's view (src/map/results-map.ts)
 */
import { describe, expect, test } from 'vitest';

import type { DeviationResult } from '../search/deviation.js';
import { createTrade } from '../test-fixtures.js';
import { type ResultShop, toPlacedShop } from './result-shops.js';
import { describePlacesTitle, describeResults, describeResultsTitle, describeShopTitle, getResultsCenter, openingCenter, type ResultsMapView, viewOfPlaces, viewOfShop } from './results-map.js';

const shop = (x: number, z: number, world: string): ResultShop => ({
    x, z, world, y: 64, shopName: undefined, shopOwner: undefined, best: undefined, tone: 'none',
    results: [{ trade: createTrade(1, 1, 'A', 1), matchResult: true, matchCost: false, displayName: 'A', displayAmount: 1 }],
});

function noDeviation(): DeviationResult | undefined {
    return;
}

const view = (shops: readonly ResultShop[], overrides: Partial<ResultsMapView> = {}): ResultsMapView => ({
    search: '', shops, total: shops.length, getDeviation: noDeviation, nearby: undefined, ...overrides,
});

describe('getResultsCenter', () => {
    test('is the tile in the middle of the world\'s shops', () => {
        expect(getResultsCenter(view([shop(0, 0, 'world'), shop(2048, 1024, 'world'), shop(-9000, 0, 'world_nether')]), 'overworld')).toEqual({ tileX: 2, tileZ: 1 });
    });

    test('takes in the Nearby circle, scaled to the Nether', () => {
        const nearby = { origin: { x: 4096, z: 0, world: 'overworld', kind: 'live' as const }, radius: 1024 };
        // In the Nether the circle is at (512, 0) with a radius of 128
        expect(getResultsCenter(view([], { nearby }), 'the_nether')).toEqual({ tileX: 1, tileZ: 0 });
        expect(getResultsCenter(view([], { nearby }), 'overworld')).toEqual({ tileX: 8, tileZ: 0 });
    });

    test('takes in what was placed, as the shops', () => {
        const frame = toPlacedShop({ key: 'egg', title: 'Dragon egg', x: 4096, y: 64, z: 0, world: 'overworld', draw: () => {}, open: () => {} });
        expect(getResultsCenter(view([shop(0, 0, 'world')], { placed: [frame] }), 'overworld')).toEqual({ tileX: 4, tileZ: 0 });
    });

    test('leaves the Nearby circle out of the End', () => {
        const nearby = { origin: { x: 4096, z: 0, world: 'overworld', kind: 'live' as const }, radius: 1024 };
        expect(getResultsCenter(view([shop(-1024, 0, 'world_the_end')], { nearby }), 'the_end')).toEqual({ tileX: -2, tileZ: 0 });
    });
});

const at = (x: number, z: number): { x: number; z: number } => ({ x, z });

describe('openingCenter', () => {
    test('is nothing when the shops fit across the map', () => {
        expect(openingCenter([at(-4000, 0), at(4000, 100), at(0, -3000)], 10_000)).toBeUndefined();
    });

    test('is spawn when far-off shops would not fit, though a busier place is nearby', () => {
        const aroundSpawn = [at(0, 0), at(200, -150), at(-300, 400)];
        const westOfSpawn = [at(-7000, 0), at(-7100, 50), at(-6900, -50), at(-7000, 100)];
        expect(openingCenter([at(0, 34_000), ...aroundSpawn, ...westOfSpawn], 10_000)).toEqual({ x: 0, z: 0 });
    });

    test('is the busiest shop when spawn has fewer than half as many around it', () => {
        const farEast = [at(30_000, 0), at(30_100, 50), at(29_900, -50)];
        expect(openingCenter([at(0, 0), ...farEast], 10_000)).toEqual(at(30_000, 0));
    });

    test('prefers the given place, such as Nearby\'s origin', () => {
        expect(openingCenter([at(20_000, 0), at(-20_000, 0)], 10_000, at(20_000, 0))).toEqual(at(20_000, 0));
    });
});

describe('describeResults', () => {
    test('counts the world\'s shops', () => {
        const shops = [shop(0, 0, 'world'), shop(5, 5, 'world_nether'), shop(9, 9, 'world_nether')];
        expect(describeResults(view(shops), 'overworld')).toBe('Overworld: 1 shop');
        expect(describeResults(view(shops, { total: 400 }), 'the_nether')).toBe('Nether: 2 shops');
    });

    test('counts the layers\' items after the shops, by what they are, here and in the title', () => {
        const mark = { x: 9, y: 64, z: 9, world: 'overworld', draw: () => {}, open: () => {} };
        const egg = toPlacedShop({ ...mark, key: 'egg', title: 'Dragon egg' }, ['collectable', 'collectables']);
        const chess = toPlacedShop({ ...mark, key: 'chess', title: 'Chess' }, ['picture', 'pictures']);
        const shops = [shop(0, 0, 'world'), shop(5, 5, 'world_nether')];
        expect(describeResults(view(shops, { placed: [egg, chess, egg] }), 'overworld')).toBe('Overworld: 1 shop, 2 collectables, 1 picture');
        expect(describeResults(view(shops, { placed: [egg] }), 'the_nether')).toBe('Nether: 1 shop');
        expect(describeResultsTitle(view([], { search: 'dragon egg', placed: [egg] }))).toBe('Dragon egg: 0 shops, 1 collectable');
    });

    test('leaves the shops out with their layer off, and says when nothing shows', () => {
        const egg = toPlacedShop({ key: 'egg', title: 'Dragon egg', x: 9, y: 64, z: 9, world: 'overworld', draw: () => {}, open: () => {} }, ['collectable', 'collectables']);
        const shops = [shop(0, 0, 'world')];
        expect(describeResults(view(shops, { placed: [egg], shopsOff: true }), 'overworld')).toBe('Overworld: 1 collectable');
        expect(describeResultsTitle(view(shops, { search: 'egg', shopsOff: true }))).toBe('Egg: nothing');
    });
});

describe('describeResultsTitle', () => {
    test('names the search and counts its shops in all worlds', () => {
        const shops = [shop(0, 0, 'world'), shop(5, 5, 'world_nether')];
        expect(describeResultsTitle(view(shops, { search: 'elytra ← diamond' }))).toBe('Elytra ← diamond: 2 shops');
        expect(describeResultsTitle(view(shops.slice(1), { search: 'by ValeriaShares' }))).toBe('By ValeriaShares: 1 shop');
    });

    test('says when there is no search, and when the map shows only the first shops', () => {
        expect(describeResultsTitle(view([shop(0, 0, 'world')], { total: 812 }))).toBe('All results: the first 1 of 812 shops');
    });
});

describe('describeShopTitle', () => {
    test('names the shop and its owner, or whichever is known', () => {
        expect(describeShopTitle({ shopName: 'enchant', shopOwner: 'xNightyy' })).toBe('enchant by xNightyy');
        expect(describeShopTitle({ shopName: undefined, shopOwner: 'xNightyy' })).toBe('xNightyy');
        expect(describeShopTitle({ shopName: undefined, shopOwner: undefined })).toBe('Shop');
    });
});

describe('viewOfShop', () => {
    test('shows the shop alone, without deals or the Nearby circle', () => {
        const alone = shop(100, 50, 'world_nether');
        const view = viewOfShop(alone);
        expect(view.shops).toEqual([alone]);
        expect(view.nearby).toBeUndefined();
        expect(view.unjudged).toBe(true);
        expect(view.getDeviation(createTrade(1, 1, 'A', 1))).toBeUndefined();
        expect(getResultsCenter(view, 'the_nether')).toEqual({ tileX: 0, tileZ: 0 });
    });
});

describe('viewOfPlaces', () => {
    test('marks every place and counts them as places, not shops', () => {
        const places = [shop(0, 0, 'world'), shop(9, 9, 'world'), shop(5, 5, 'world_nether')];
        const view = viewOfPlaces(places);
        expect(view.shops).toEqual(places);
        expect(view.getDeviation(createTrade(1, 1, 'A', 1))).toBeUndefined();
        expect(describeResults(view, 'overworld')).toBe('Overworld: 2 places');
        expect(describeResults(view, 'the_nether')).toBe('Nether: 1 place');
    });
});

describe('describePlacesTitle', () => {
    test('names what was seen when every place shows the same', () => {
        expect(describePlacesTitle(['Dragon Egg', 'Dragon Egg'])).toBe('Dragon Egg: 2 places');
    });

    test('only counts places that show different things, or untitled ones', () => {
        expect(describePlacesTitle(['Sunset', 'Harbour', 'Sunset'])).toBe('3 places');
        expect(describePlacesTitle([undefined])).toBe('1 place');
    });
});
