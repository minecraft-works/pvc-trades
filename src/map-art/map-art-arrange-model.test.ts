import { describe, expect, test } from 'vitest';

import { type Arrangement, commonName, layoutFromNames, leaveOut, place, placeFirstFree, startArrangement, suggestSize, takeOut, toPiece, turn, withMargin } from './map-art-arrange-model.js';

const map = (hash: string, name = ''): { hash: string; name: string } => ({ hash, name });

/**
 * Three maps without position names, all in the tray
 * @returns The arrangement
 */
function start(): Arrangement {
    return startArrangement([map('a'), map('b'), map('c')]);
}

describe('layoutFromNames', () => {
    test('corner words lay out a 2 × 2', () => {
        const layout = layoutFromNames([map('br', 'BIF Logo BR'), map('tl', 'BIF Logo TL'), map('bl', 'BIF Logo BL'), map('tr', 'BIF Logo TR')]);

        expect(layout).toMatchObject({ width: 2, height: 2, tray: [] });
        expect(layout?.cells.map(cell => cell?.hash)).toEqual(['tl', 'tr', 'bl', 'br']);
    });

    test('column_row numbers, from 0 or 1', () => {
        const fromZero = layoutFromNames([map('a', 'Napoleon 0_0'), map('b', 'Napoleon 1_0'), map('c', 'Napoleon 0_1'), map('d', 'Napoleon 1_1')]);
        const fromOne = layoutFromNames([map('a', 'Cat (1,1)'), map('b', 'Cat (2,1)')]);

        expect(fromZero?.cells.map(cell => cell?.hash)).toEqual(['a', 'b', 'c', 'd']);
        expect(fromOne).toMatchObject({ width: 2, height: 1 });
    });

    test('a 3 × 3 of row and column words, and row-column numbers', () => {
        const words = ['TL', 'TM', 'TR', 'ML', 'MM', 'MR', 'BL', 'BM', 'BR'];
        const grid = layoutFromNames(words.map(word => map(word, `Garden ${word}`)));
        const rowColumn = layoutFromNames([map('a', 'Wall r1c1'), map('b', 'Wall r1c2'), map('c', 'Wall row 2 col 1')]);

        expect(grid?.cells.map(cell => cell?.hash)).toEqual(words);
        expect(rowColumn?.cells.map(cell => cell?.hash)).toEqual(['a', 'b', 'c', undefined]);
    });

    test.each([
        ['names without positions', [map('a', 'Sunset'), map('b', 'Sunset')]],
        ['two base names', [map('a', 'Cat 0_0'), map('b', 'Dog 1_0')]],
        ['two maps on one square', [map('a', 'Cat TL'), map('b', 'Cat TL')]],
        ['a single map', [map('a', 'Cat TL')]],
    ])('nothing for %s', (_name, maps) => {
        expect(layoutFromNames(maps)).toBeUndefined();
    });
});

describe('arranging', () => {
    test('without position names the maps start in the tray of an empty grid, at least 3 × 3', () => {
        expect(start()).toMatchObject({ width: 3, height: 3, tray: ['a', 'b', 'c'] });
        expect(suggestSize(5)).toEqual({ width: 3, height: 2 });
    });

    test('places, swaps, turns and takes out maps', () => {
        let arrangement = place(start(), { from: 'tray', hash: 'a' }, 0);
        arrangement = place(arrangement, { from: 'tray', hash: 'b' }, 0);
        expect(arrangement.cells[0]?.hash).toBe('b');
        expect(arrangement.tray).toEqual(['c', 'a']);

        arrangement = place(arrangement, { from: 'tray', hash: 'a' }, 4);
        arrangement = place(arrangement, { from: 'cell', index: 4 }, 0);
        expect(arrangement.cells[0]?.hash).toBe('a');
        expect(arrangement.cells[4]?.hash).toBe('b');

        arrangement = turn(turn(arrangement, 0), 0);
        expect(arrangement.cells[0]).toEqual({ hash: 'a', rotation: 2 });
        arrangement = takeOut(arrangement, 0);
        expect(arrangement.cells[0]).toBeUndefined();
        expect(arrangement.tray).toEqual(['c', 'a']);
    });

    test('the grid keeps one free row and column around the maps, and drops the empty ones beyond', () => {
        const corner = withMargin(place(start(), { from: 'tray', hash: 'a' }, 0));
        expect(corner).toMatchObject({ width: 3, height: 3 });
        expect(corner.cells.map(cell => cell?.hash)).toEqual([undefined, undefined, undefined, undefined, 'a', undefined, undefined, undefined, undefined]);

        const wider = withMargin(place(corner, { from: 'tray', hash: 'b' }, 5));
        expect(wider).toMatchObject({ width: 4, height: 3 });
        expect(wider.cells.map(cell => cell?.hash)).toEqual([undefined, undefined, undefined, undefined, undefined, 'a', 'b', undefined, undefined, undefined, undefined, undefined]);

        const back = withMargin(takeOut(wider, 6));
        expect(back).toMatchObject({ width: 3, height: 3 });
    });

    test('a click puts a tray map on the first free square, and the bin leaves a map out', () => {
        let arrangement = placeFirstFree(start(), 'b');
        expect(arrangement.cells[0]?.hash).toBe('b');
        arrangement = leaveOut(arrangement, { from: 'cell', index: 0 });
        arrangement = leaveOut(arrangement, { from: 'tray', hash: 'c' });

        expect(arrangement.cells.every(cell => cell === undefined)).toBe(true);
        expect(arrangement.tray).toEqual(['a']);
    });

    test('position names lay the picture out with a free ring around it', () => {
        const named = startArrangement([map('tl', 'BIF Logo TL'), map('tr', 'BIF Logo TR'), map('bl', 'BIF Logo BL'), map('br', 'BIF Logo BR')]);

        expect(named).toMatchObject({ width: 4, height: 4, tray: [] });
        expect(named.cells[5]?.hash).toBe('tl');
        expect(named.cells[10]?.hash).toBe('br');
    });

    test('the piece to save leaves out empty outer rows and columns, and needs 2 maps', () => {
        let arrangement = place(start(), { from: 'tray', hash: 'a' }, 4);
        expect(toPiece(arrangement)).toBeUndefined();
        arrangement = turn(place(arrangement, { from: 'tray', hash: 'b' }, 8), 8);

        expect(toPiece(arrangement)).toEqual({ width: 2, height: 2, cells: [{ hash: 'a', rotation: 0 }, undefined, undefined, { hash: 'b', rotation: 1 }] });
    });

    test('the starting name is the one the maps share, without position words', () => {
        expect(commonName([map('a', 'BIF Logo TL'), map('b', 'bif logo BR')])).toBe('BIF Logo');
        expect(commonName([map('a', 'Cat'), map('b', 'Dog')])).toBe('');
    });
});