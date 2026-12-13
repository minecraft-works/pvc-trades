/**
 * The map art index (ADR-049, docs/map-art.md): the published pictures by shop and item, with
 * the bundles of maps trade windows showed, the gallery of every picture, the larger pictures,
 * and the item frames each hangs in, built from five tables. map-art-index-store.ts stores it
 * and serves the stored copy (ADR-055).
 *
 * @module workers/history/map-art-index
 */

import { sha1Hex } from '../shared/http.js';
import type { D1Database } from './d1.js';
import { numberOf, type Row, runs, text } from './rows.js';

/** Version of the index's shape (docs/map-art.md), also of the signatures and groups */
export const MAP_ART_VERSION = 1;

const DAY_MS = 86_400_000;

/**
 * A time as the index gives it: the day only, so the public index doesn't say
 * to the second when a player stood at a frame (the database keeps the time)
 * @param ms - Time (ms since the epoch)
 * @returns The start of its UTC day, unix seconds
 */
function toDay(ms: number): number {
    return Math.floor(ms / DAY_MS) * (DAY_MS / 1000);
}

/** An item of a shop in the index */
interface IndexItem {
    readonly type: string;
    readonly name: string;
    /** Hashes; a bundle's slot nobody sent is undefined, which JSON writes as null */
    readonly pictures: readonly (string | undefined)[];
}

/** A shop in the index */
interface IndexShop {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly items: readonly IndexItem[];
}

/** A place in the index: a frame a picture or piece hangs in */
interface IndexPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    /** Last reported, unix seconds */
    readonly at: number;
}

/** A picture in the index's gallery */
interface GalleryEntry {
    readonly hash: string;
    readonly name: string;
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string };
    readonly places: readonly IndexPlace[];
    /** Last sent, unix seconds */
    readonly at: number;
    /** First found, unix seconds (the day) */
    readonly first?: number;
}

/** A published row */
interface PictureRow {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly type: string;
    readonly name: string;
    readonly part: number;
    /** Maps in the bundle; 0 for a filled map */
    readonly parts: number;
    readonly hash: string;
}

/**
 * A published row, typed
 * @param row - Row of `map_art`
 * @returns The row, or undefined when its place is not numbers
 */
function toPictureRow(row: Row): PictureRow | undefined {
    const [x, y, z] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z')];
    if (x === undefined || y === undefined || z === undefined) { return undefined; }
    return {
        x, y, z,
        world: text(row, 'world'), type: text(row, 'type'), name: text(row, 'name'),
        part: numberOf(row, 'part') ?? 0, parts: numberOf(row, 'parts') ?? 0, hash: text(row, 'hash'),
    };
}

/**
 * One item of a shop: a filled map's pictures newest first, a bundle's by slot
 * @param rows - The item's rows, ordered by part and newest first
 * @returns The item, or undefined without rows
 */
function toItem(rows: readonly PictureRow[]): IndexItem | undefined {
    const [first] = rows;
    if (!first) { return undefined; }
    if (first.type === 'FILLED_MAP') { return { type: first.type, name: first.name, pictures: rows.map(row => row.hash) }; }
    const parts = first.parts || Math.max(...rows.map(row => row.part)) + 1;
    return {
        type: first.type,
        name: first.name,
        pictures: Array.from({ length: parts }, (_unused, part) => rows.find(row => row.part === part)?.hash),
    };
}

/**
 * Group the published rows by shop and item
 * @param rows - Rows ordered by place, item, part and newest first
 * @returns The index's shops
 */
function groupRows(rows: readonly Row[]): IndexShop[] {
    const pictures = rows.map(row => toPictureRow(row)).filter(row => row !== undefined);
    return runs(pictures, row => [row.world, row.x, row.y, row.z].join(',')).flatMap((shop) => {
        const [first] = shop;
        if (!first) { return []; }
        const items = runs(shop, row => `${row.type}\u0000${row.name}`).map(item => toItem(item)).filter(item => item !== undefined);
        return [{ x: first.x, y: first.y, z: first.z, world: first.world, items }];
    });
}

/**
 * A shop's place as one key
 * @param shop - Its block and world
 * @returns `world,x,y,z`
 */
function placeOf(shop: Readonly<{ world: string; x: number; y: number; z: number }>): string {
    return [shop.world, shop.x, shop.y, shop.z].join(',');
}

/**
 * Add the bundles of maps trade windows showed that have no pictures yet:
 * their slots, all empty, so the page knows they are map art
 * @param shops - The index's shops from the published pictures
 * @param rows - Rows of `map_bundle`
 * @returns The shops with those bundles
 */
function addBundles(shops: readonly IndexShop[], rows: readonly Row[]): readonly IndexShop[] {
    const bundles = rows.flatMap((row) => {
        const [x, y, z, maps] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'maps')];
        if (x === undefined || y === undefined || z === undefined || maps === undefined) { return []; }
        const shop = { x, y, z, world: text(row, 'world') };
        return [{ shop, place: placeOf(shop), item: { type: text(row, 'type'), name: text(row, 'name'), pictures: Array.from<string | undefined>({ length: maps }) } }];
    });
    const extended = shops.map((shop) => {
        const place = placeOf(shop);
        const added = bundles.filter(bundle => bundle.place === place
            && !shop.items.some(item => item.type === bundle.item.type && item.name === bundle.item.name));
        return added.length === 0 ? shop : { ...shop, items: [...shop.items, ...added.map(bundle => bundle.item)] };
    });
    const known = new Set(shops.map(shop => placeOf(shop)));
    const others = runs(bundles.filter(bundle => !known.has(bundle.place)), bundle => bundle.place)
        .flatMap(run => (run[0] ? [{ ...run[0].shop, items: run.map(bundle => bundle.item) }] : []));
    return [...extended, ...others];
}

/**
 * The index's entity tag: a short hash of its exact text
 * @param body - The index's text
 * @returns Quoted tag
 */
export async function mapArtEntityTag(body: string): Promise<string> {
    const digest = await sha1Hex(body);
    return `"m${String(MAP_ART_VERSION)}-${digest.slice(0, 16)}"`;
}

/**
 * The published places by key, newest first
 * @param rows - Rows of `map_place`, ordered by key and newest first
 * @returns Places by picture hash or piece key
 */
function toPlaces(rows: readonly Row[]): ReadonlyMap<string, readonly IndexPlace[]> {
    const places = rows.flatMap((row) => {
        const [x, y, z, at] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'reported_at')];
        if (x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        return [{ key: text(row, 'key'), place: { x, y, z, world: text(row, 'world'), at: toDay(at) } }];
    });
    return new Map(runs(places, entry => entry.key).map(run => [run[0]?.key ?? '', run.map(entry => entry.place)]));
}

/**
 * The gallery: every published picture, newest first
 * @param rows - Rows of `map_gallery`
 * @param places - The published places by hash
 * @returns The index's gallery entries
 */
function toGallery(rows: readonly Row[], places: ReadonlyMap<string, readonly IndexPlace[]>): readonly GalleryEntry[] {
    return rows.flatMap((row) => {
        const [x, y, z, at] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'reported_at')];
        if (x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        const world = text(row, 'world');
        const hash = text(row, 'hash');
        const first = numberOf(row, 'first_seen');
        return [{
            hash,
            name: text(row, 'name'),
            ...(world !== '' && { seen: { x, y, z, world } }),
            places: places.get(hash) ?? [],
            at: toDay(at),
            ...(first !== undefined && { first: toDay(first) }),
        }];
    });
}

/**
 * The larger pictures: every published piece, newest first
 * @param rows - Rows of `map_piece`
 * @param places - The published places by key
 * @returns The index's pieces
 */
function toPieces(rows: readonly Row[], places: ReadonlyMap<string, readonly IndexPlace[]>): readonly unknown[] {
    return rows.flatMap((row) => {
        const [width, height, x, y, z, at] = ['width', 'height', 'x', 'y', 'z', 'reported_at'].map(column => numberOf(row, column));
        if (width === undefined || height === undefined || x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        let cells: unknown;
        try {
            cells = JSON.parse(text(row, 'cells'));
        } catch {
            return [];
        }
        if (!Array.isArray(cells) || cells.length !== width * height) { return []; }
        const key = text(row, 'key');
        const world = text(row, 'world');
        return [{ name: text(row, 'name'), ...(world !== '' && { seen: { x, y, z, world } }), places: places.get(key) ?? [], at: toDay(at), key, width, height, cells }];
    });
}

/**
 * Build the index from the published rows
 * @param database - Database
 * @returns The index's text
 */
export async function buildMapArtIndex(database: D1Database): Promise<string> {
    const [linked, gallery, pieces, places, bundles] = await Promise.all([
        database.prepare(`SELECT world, x, y, z, type, name, part, parts, hash FROM map_art
            ORDER BY world, x, y, z, type, name, part, reported_at DESC, hash`).all(),
        database.prepare(`SELECT g.hash, g.name, g.world, g.x, g.y, g.z, g.reported_at, p.first_seen FROM map_gallery g
            JOIN map_picture p ON p.hash = g.hash WHERE g.pending = 0 ORDER BY g.reported_at DESC, g.hash`).all(),
        database.prepare(`SELECT key, width, height, cells, name, world, x, y, z, reported_at FROM map_piece
            WHERE pending = 0 ORDER BY reported_at DESC, key`).all(),
        database.prepare(`SELECT key, world, x, y, z, reported_at FROM map_place
            WHERE pending = 0 ORDER BY key, reported_at DESC, world, x, y, z`).all(),
        database.prepare('SELECT world, x, y, z, type, name, maps FROM map_bundle WHERE pending = 0 ORDER BY world, x, y, z, type, name').all(),
    ]);
    const byKey = toPlaces(places.results);
    return JSON.stringify({ v: MAP_ART_VERSION, shops: addBundles(groupRows(linked.results), bundles.results), gallery: toGallery(gallery.results, byKey), pieces: toPieces(pieces.results, byKey) });
}
