import { describe, expect, test } from 'vitest';

import type { MapArtIndex } from '../contracts/map-art-index.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { buildMapArtLookup, type GalleryPicture } from './map-art-index.js';
import { countSales, createSellsCheck, describeSales, pictureSearch } from './map-art-sales.js';

/**
 * A picture with its sales
 * @param hash - Its hash
 * @param name - Its name
 * @param stocks - Each sale's stock
 * @returns The picture
 */
function picture(hash: string, name: string, stocks: readonly number[]): GalleryPicture {
    return { hash, name, places: [], at: 0, first: 0, sales: stocks.map(stock => createTrade(1, 5, 'Filled map', stock)) };
}

describe('pictureSearch', () => {
    const pictures = [picture('raccoon', 'Golden Raccoon', [1, 3, 0]), picture('chess', '', [2]), picture('gone', 'Gone', [0])];
    const counts = countSales(pictures);

    test('lists the picture itself, counting its trades with stock', () => {
        expect(pictureSearch(pictures[0] ?? picture('', '', []), counts)).toEqual({ picture: { key: 'raccoon', name: 'Golden Raccoon' }, count: 2 });
    });

    test('names a picture without a name for what it is', () => {
        expect(pictureSearch(pictures[1] ?? picture('', '', []), counts)?.picture.name).toBe('Unnamed map');
    });

    test('has none for a picture no shop has in stock', () => {
        expect(pictureSearch(pictures[2] ?? picture('', '', []), counts)).toBeUndefined();
        expect(pictureSearch(picture('unknown', 'Unknown', []), counts)).toBeUndefined();
    });
});

describe('describeSales', () => {
    test('counts the trades in words', () => {
        expect(describeSales({ count: 1 })).toBe('1 trade');
        expect(describeSales({ count: 2 })).toBe('2 trades');
    });
});

/**
 * A trade of the map art shop (or of one elsewhere)
 * @param type - What it gives
 * @param name - Its name
 * @param x - Where the shop is
 * @returns The trade
 */
function at(type: string, name: string, x = -56): Trade {
    return { ...createTrade(1, 5, name, 1), x, y: 66, z: 55, world: 'world', resultItem: { type, name, amount: 1 } };
}

describe('createSellsCheck', () => {
    const SUNSET = 'a'.repeat(64);
    const CHESS = 'c'.repeat(64);
    const WALL = 'd'.repeat(64);
    const index: MapArtIndex = {
        v: 1,
        shops: [{
            x: -56, y: 66, z: 55, world: 'overworld',
            items: [{ type: 'FILLED_MAP', name: 'Sunset', pictures: [SUNSET] }, { type: 'BUNDLE', name: 'Bundle', pictures: [CHESS, null] }],
        }],
        gallery: [{ hash: SUNSET, name: 'Sunset', places: [], at: 2 }, { hash: CHESS, name: 'Chess', places: [], at: 1 }],
        pieces: [{ key: WALL, name: 'Wall', places: [], at: 3, width: 2, height: 1, cells: [[SUNSET, 0], [CHESS, 0]] }],
    };
    const sells = createSellsCheck(buildMapArtLookup(index), index);

    test('a trade sells a picture when what it gives shows it, whatever the item is called', () => {
        expect(sells(at('FILLED_MAP', 'Sunset'), SUNSET)).toBe(true);
        expect(sells(at('BUNDLE', 'Bundle'), CHESS)).toBe(true);
        expect(sells(at('BUNDLE', 'Bundle'), SUNSET)).toBe(false);
    });

    test('another shop\'s map or bundle of the same name sells nothing of it', () => {
        expect(sells(at('FILLED_MAP', 'Sunset', 900), SUNSET)).toBe(false);
        expect(sells(at('BUNDLE', 'Bundle', 900), CHESS)).toBe(false);
    });

    test('a larger picture is sold by a trade that gives any of its maps', () => {
        expect(sells(at('FILLED_MAP', 'Sunset'), WALL)).toBe(true);
        expect(sells(at('BUNDLE', 'Bundle'), WALL)).toBe(true);
    });
});