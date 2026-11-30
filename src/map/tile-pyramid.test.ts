import { describe, expect, test } from 'vitest';

import { toLeafletCoordsRelative } from './map-math.js';
import { getActivePyramidLevel, getLevelsToLoad, getTileLatLngBounds, getTileRangeInView } from './tile-pyramid.js';

describe('getActivePyramidLevel', () => {
    test('detail from zoom 0 up, one coarser level per zoom level below', () => {
        expect(getActivePyramidLevel(3)).toBe(4);
        expect(getActivePyramidLevel(0)).toBe(4);
        expect(getActivePyramidLevel(-0.5)).toBe(3);
        expect(getActivePyramidLevel(-1)).toBe(3);
        expect(getActivePyramidLevel(-1.5)).toBe(2);
        expect(getActivePyramidLevel(-3)).toBe(1);
        expect(getActivePyramidLevel(-3.01)).toBe(0);
        expect(getActivePyramidLevel(-5)).toBe(0);
    });
});

describe('getLevelsToLoad', () => {
    test('the shown level and the coarse underlay beneath it', () => {
        expect(getLevelsToLoad(0)).toEqual([4, 0]);
        expect(getLevelsToLoad(-2)).toEqual([2, 0]);
    });

    test('only the underlay when it is the shown level', () => {
        expect(getLevelsToLoad(-5)).toEqual([0]);
    });
});

describe('getTileLatLngBounds', () => {
    test('a detail tile relative to the centre tile', () => {
        expect(getTileLatLngBounds({ tileX: 1, tileZ: 0, blocksPerTile: 512 }, { tileX: 0, tileZ: 0 })).toEqual([[-512, 512], [-0, 1024]]);
        expect(getTileLatLngBounds({ tileX: 3, tileZ: -2, blocksPerTile: 512 }, { tileX: 2, tileZ: -2 })).toEqual([[-512, 512], [-0, 1024]]);
    });

    test('a coarse tile covers more blocks', () => {
        expect(getTileLatLngBounds({ tileX: -1, tileZ: 1, blocksPerTile: 8192 }, { tileX: 1, tileZ: 2 })).toEqual([[-15_360, -8704], [-7168, -512]]);
    });

    test('places a block inside its tile', () => {
        const center = { tileX: 2, tileZ: -3 };
        const [[south, west], [north, east]] = getTileLatLngBounds({ tileX: 0, tileZ: 0, blocksPerTile: 2048 }, center);
        const { lat, lng } = toLeafletCoordsRelative(100, 1500, center.tileX, center.tileZ);
        expect(lng).toBeGreaterThanOrEqual(west);
        expect(lng).toBeLessThan(east);
        expect(lat).toBeLessThanOrEqual(north);
        expect(lat).toBeGreaterThan(south);
    });
});

describe('getTileRangeInView', () => {
    test('tiles covering a view around the centre tile', () => {
        expect(getTileRangeInView({ west: 0, east: 600, north: 0, south: -100 }, 512, { tileX: 0, tileZ: 0 }))
            .toEqual({ minTileX: 0, maxTileX: 1, minTileZ: 0, maxTileZ: 0 });
        expect(getTileRangeInView({ west: -10, east: 10, north: 10, south: -10 }, 512, { tileX: 5, tileZ: -5 }))
            .toEqual({ minTileX: 4, maxTileX: 5, minTileZ: -6, maxTileZ: -5 });
    });

    test('coarser levels need fewer tiles', () => {
        expect(getTileRangeInView({ west: -3000, east: 3000, north: 3000, south: -3000 }, 8192, { tileX: 0, tileZ: 0 }))
            .toEqual({ minTileX: -1, maxTileX: 0, minTileZ: -1, maxTileZ: 0 });
    });

    test('every tile of the range overlaps the view', () => {
        const center = { tileX: 3, tileZ: 7 };
        const view = { west: -700, east: 300, north: 250, south: -900 };
        const range = getTileRangeInView(view, 1024, center);
        for (const tileX of [range.minTileX, range.maxTileX]) {
            for (const tileZ of [range.minTileZ, range.maxTileZ]) {
                const [[south, west], [north, east]] = getTileLatLngBounds({ tileX, tileZ, blocksPerTile: 1024 }, center);
                expect(west <= view.east && east > view.west && south <= view.north && north > view.south).toBe(true);
            }
        }
    });
});
