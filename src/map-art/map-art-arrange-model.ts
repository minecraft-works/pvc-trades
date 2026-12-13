/**
 * Arranging map art by hand (ADR-049): maps laid out in a grid into one larger
 * picture, saved with `POST /map-art/piece`. Pure: reading positions from map
 * names ("BIF Logo TL", "Napoleon 1_0"), and the grid's moves. Only the lazy
 * arrange dialog imports it.
 *
 * @module map-art/map-art-arrange-model
 */

import { SYNC_LIMITS } from '../contracts/limits.js';

/** Most frames across or down */
const MAX_SIDE = SYNC_LIMITS.MAX_PIECE_SIDE;

/** A map in the grid: its picture and quarter turns clockwise */
export interface Cell {
    readonly hash: string;
    readonly rotation: number;
}

/** The grid being arranged, and the maps not placed yet */
export interface Arrangement {
    readonly width: number;
    readonly height: number;
    /** Row by row from the top left; undefined for an empty square */
    readonly cells: readonly (Cell | undefined)[];
    /** Maps not in the grid, in the order they were picked */
    readonly tray: readonly string[];
}

/** A map to arrange: its picture and its name */
export interface NamedMap {
    readonly hash: string;
    readonly name: string;
}

/** A position a name gives: column and row, and the name without it */
interface NamedPosition {
    readonly base: string;
    readonly column: number;
    readonly row: number;
}

/** Rows and columns of corner and edge words: T/M/B and L/C/M/R */
const ROWS: Readonly<Record<string, number>> = { t: 0, top: 0, m: 1, middle: 1, mid: 1, c: 1, center: 1, centre: 1, b: 2, bottom: 2 };
const COLUMNS: Readonly<Record<string, number>> = { l: 0, left: 0, m: 1, middle: 1, mid: 1, c: 1, center: 1, centre: 1, r: 2, right: 2 };

/** The end of a name: "TL", "BR", "top left", "MM": a row word, then a column word */
const CORNER: Readonly<RegExp> = /[\s_-](?<row>[tmbc]|top|middle|mid|bottom|center|centre)[\s_-]?(?<column>[lmcr]|left|middle|mid|right|center|centre)$/iu;

/** The end of a name: "1_0", "1-0", "(1,0)", "1,0": column, then row */
const NUMBERS: Readonly<RegExp> = /[\s_-]\(?(?<column>\d{1,2}) ?[,_-] ?(?<row>\d{1,2})\)?$/u;

/** The end of a name: "r1c2", "row 1 col 2" */
const ROW_COLUMN: Readonly<RegExp> = /[\s_-]r(?:ow)? ?(?<row>\d{1,2})[\s_-]?c(?:ol(?:umn)?)? ?(?<column>\d{1,2})$/iu;

/**
 * The position corner and edge words give: "TL", "BR", "top left"
 * @param text - The map's name, trimmed
 * @returns Its base name, column and row, or undefined
 */
function readCorner(text: string): NamedPosition | undefined {
    const corner = CORNER.exec(text);
    const row = ROWS[corner?.groups?.['row']?.toLowerCase() ?? ''];
    const column = COLUMNS[corner?.groups?.['column']?.toLowerCase() ?? ''];
    return corner && row !== undefined && column !== undefined ? { base: text.slice(0, corner.index), column, row } : undefined;
}

/**
 * The position a map's name gives, if any
 * @param name - The map's name
 * @returns Its base name, column and row (as written: not yet from 0), or undefined
 */
function readPosition(name: string): NamedPosition | undefined {
    const text = name.trim();
    const corner = readCorner(text);
    if (corner) { return corner; }
    const numbers = ROW_COLUMN.exec(text) ?? NUMBERS.exec(text);
    if (!numbers?.groups) { return undefined; }
    return { base: text.slice(0, numbers.index), column: Number(numbers.groups['column']), row: Number(numbers.groups['row']) };
}

/**
 * A grid's width and height for a number of maps: as square as can be
 * @param count - Maps
 * @returns Columns and rows
 */
export function suggestSize(count: number): { readonly width: number; readonly height: number } {
    const width = Math.min(MAX_SIDE, Math.max(1, Math.ceil(Math.sqrt(count))));
    return { width, height: Math.min(MAX_SIDE, Math.max(1, Math.ceil(count / width))) };
}

/**
 * An empty grid
 * @param size - Squares
 * @returns Every square empty
 */
function emptyCells(size: number): readonly (Cell | undefined)[] {
    return Array.from({ length: size }, (): Cell | undefined => undefined);
}

/**
 * Number the values from 0 in order, skipping the gaps (corner words have no middle in a 2 × 2)
 * @param values - Values as written
 * @returns Each value's place
 */
function ranks(values: readonly number[]): ReadonlyMap<number, number> {
    return new Map([...new Set(values)].toSorted((a, b) => a - b).map((value, rank) => [value, rank]));
}

/**
 * Lay out maps the way their names say ("TL"/"BR", "0_1", "r1c2"), when every
 * one has a position under one base name and no two share one. A 2 × 2 named
 * with corners only (TL, TR, BL, BR) is 2 × 2, not 3 × 3
 * @param maps - The maps
 * @returns The arrangement, or undefined when the names don't place them all
 */
export function layoutFromNames(maps: readonly NamedMap[]): Arrangement | undefined {
    const placed = maps.flatMap((map) => {
        const position = readPosition(map.name);
        return position ? [{ hash: map.hash, ...position }] : [];
    });
    if (maps.length < 2 || placed.length !== maps.length) { return undefined; }
    if (new Set(placed.map(({ base }) => base.trim().toLowerCase())).size !== 1) { return undefined; }
    const columns = ranks(placed.map(({ column }) => column));
    const rows = ranks(placed.map(({ row }) => row));
    const width = columns.size;
    const height = rows.size;
    if (width > MAX_SIDE || height > MAX_SIDE) { return undefined; }
    const squares = new Map(placed.map(({ hash, column, row }) => [(rows.get(row) ?? 0) * width + (columns.get(column) ?? 0), hash]));
    if (squares.size !== placed.length) { return undefined; }
    const cells = Array.from({ length: width * height }, (_unused, index): Cell | undefined => {
        const hash = squares.get(index);
        return hash === undefined ? undefined : { hash, rotation: 0 };
    });
    return { width, height, cells, tray: [] };
}

/**
 * Start arranging some maps: as their names say, else an empty grid with every map in the tray
 * @param maps - The maps
 * @returns The arrangement, with a free row and column around a laid-out picture
 */
export function startArrangement(maps: readonly NamedMap[]): Arrangement {
    const named = layoutFromNames(maps);
    if (named) { return withMargin(named); }
    const suggested = suggestSize(maps.length);
    const width = Math.max(3, suggested.width);
    const height = Math.max(3, suggested.height);
    return { width, height, cells: emptyCells(width * height), tray: maps.map(map => map.hash) };
}

/** Where a map is taken from: the tray, or a square of the grid */
export type Source = { readonly from: 'tray'; readonly hash: string } | { readonly from: 'cell'; readonly index: number };

/**
 * Put a map on a square: from the tray it leaves the tray, from another square
 * it moves; a map already on the square swaps places with it
 * @param arrangement - The grid and tray
 * @param source - The map to put
 * @param index - The square
 * @returns The new arrangement
 */
export function place(arrangement: Arrangement, source: Source, index: number): Arrangement {
    if (index < 0 || index >= arrangement.cells.length) { return arrangement; }
    const there = arrangement.cells[index];
    if (source.from === 'tray') {
        if (!arrangement.tray.includes(source.hash)) { return arrangement; }
        const cells = arrangement.cells.map((cell, at) => (at === index ? { hash: source.hash, rotation: 0 } : cell));
        const tray = arrangement.tray.filter(hash => hash !== source.hash);
        return { ...arrangement, cells, tray: there ? [...tray, there.hash] : tray };
    }
    const moving = arrangement.cells[source.index];
    if (!moving || source.index === index) { return arrangement; }
    const swap = (cell: Cell | undefined, at: number): Cell | undefined => {
        if (at === index) { return moving; }
        return at === source.index ? there : cell;
    };
    return { ...arrangement, cells: arrangement.cells.map(swap) };
}

/**
 * Turn the map on a square a quarter clockwise
 * @param arrangement - The grid and tray
 * @param index - The square
 * @returns The new arrangement
 */
export function turn(arrangement: Arrangement, index: number): Arrangement {
    return { ...arrangement, cells: arrangement.cells.map((cell, at) => (at === index && cell ? { ...cell, rotation: (cell.rotation + 1) % 4 } : cell)) };
}

/**
 * Take the map off a square, back to the tray
 * @param arrangement - The grid and tray
 * @param index - The square
 * @returns The new arrangement
 */
export function takeOut(arrangement: Arrangement, index: number): Arrangement {
    const cell = arrangement.cells[index];
    if (!cell) { return arrangement; }
    return { ...arrangement, cells: arrangement.cells.map((other, at) => (at === index ? undefined : other)), tray: [...arrangement.tray, cell.hash] };
}

/**
 * The grid with one free row and column around the maps on every side (as far
 * as {@link MAX_SIDE} allows), so a map can be dropped next to the picture
 * anywhere; empty rows and columns beyond that go. An empty grid stays as it is
 * @param arrangement - The grid and tray
 * @returns The grid with its margin
 */
export function withMargin(arrangement: Arrangement): Arrangement {
    const filled = arrangement.cells.flatMap((cell, index) => (cell ? [{ column: index % arrangement.width, row: Math.floor(index / arrangement.width) }] : []));
    if (filled.length === 0) { return arrangement; }
    const left = Math.min(...filled.map(({ column }) => column));
    const top = Math.min(...filled.map(({ row }) => row));
    const used = { width: Math.max(...filled.map(({ column }) => column)) - left + 1, height: Math.max(...filled.map(({ row }) => row)) - top + 1 };
    const width = Math.min(MAX_SIDE, used.width + 2);
    const height = Math.min(MAX_SIDE, used.height + 2);
    // The free column (row) before the maps, when the grid has room for it
    const shiftX = width > used.width ? 1 : 0;
    const shiftY = height > used.height ? 1 : 0;
    const cells = Array.from({ length: width * height }, (_unused, index) => {
        const column = (index % width) - shiftX;
        const row = Math.floor(index / width) - shiftY;
        const inside = column >= 0 && column < used.width && row >= 0 && row < used.height;
        return inside ? arrangement.cells[(top + row) * arrangement.width + left + column] : undefined;
    });
    return { ...arrangement, width, height, cells };
}

/**
 * Put a map from the tray on the first free square
 * @param arrangement - The grid and tray
 * @param hash - The map
 * @returns The new arrangement; as it was when no square is free
 */
export function placeFirstFree(arrangement: Arrangement, hash: string): Arrangement {
    const free = arrangement.cells.findIndex(cell => !cell);
    return free === -1 ? arrangement : place(arrangement, { from: 'tray', hash }, free);
}

/**
 * Leave a map out of the picture (the bin): off the grid and out of the tray
 * @param arrangement - The grid and tray
 * @param source - The map
 * @returns The new arrangement
 */
export function leaveOut(arrangement: Arrangement, source: Source): Arrangement {
    if (source.from === 'tray') { return { ...arrangement, tray: arrangement.tray.filter(hash => hash !== source.hash) }; }
    return { ...arrangement, cells: arrangement.cells.map((cell, at) => (at === source.index ? undefined : cell)) };
}

/**
 * The larger picture to save: the grid without its empty outer rows and columns
 * @param arrangement - The grid
 * @returns Its size and cells (undefined for an empty square: null in JSON), or undefined with fewer than 2 maps
 */
export function toPiece(arrangement: Arrangement): { readonly width: number; readonly height: number; readonly cells: readonly (Cell | undefined)[] } | undefined {
    const filled = arrangement.cells.flatMap((cell, index) => (cell ? [{ column: index % arrangement.width, row: Math.floor(index / arrangement.width) }] : []));
    if (filled.length < 2) { return undefined; }
    const left = Math.min(...filled.map(({ column }) => column));
    const right = Math.max(...filled.map(({ column }) => column));
    const top = Math.min(...filled.map(({ row }) => row));
    const bottom = Math.max(...filled.map(({ row }) => row));
    const width = right - left + 1;
    const height = bottom - top + 1;
    const cells = Array.from({ length: width * height }, (_unused, index) => arrangement.cells[(top + Math.floor(index / width)) * arrangement.width + left + (index % width)]);
    return { width, height, cells };
}

/**
 * The name the maps share, without position words: the starting name of the larger picture
 * @param maps - The maps
 * @returns e.g. "BIF Logo" for "BIF Logo TL" and "BIF Logo BR"; '' when they share none
 */
export function commonName(maps: readonly NamedMap[]): string {
    const bases = maps.map(map => (readPosition(map.name)?.base ?? map.name).trim()).filter(Boolean);
    const [first] = bases;
    return first !== undefined && bases.every(base => base.toLowerCase() === first.toLowerCase()) ? first : '';
}