/**
 * Finding a trade's pictures in the map art index (ADR-049, docs/map-art.md;
 * its schema is contracts/map-art-index.ts), and the Map Art page's pictures.
 * Pure; only lazy code imports it.
 *
 * @module map-art/map-art-index
 */

import type { MapArtIndex } from '../contracts/map-art-index.js';
import { isTradable } from '../library.js';
import { getWorldId } from '../map/worlds.js';
import type { ShopFilter } from '../search/shop-filter.js';
import type { Item, Trade } from '../types.js';
import type { GalleryEntry } from '../views/gallery-filter.js';

/** Where a trade is sold and what it gives */
export interface MapArtTrade {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** The feed's world name (`world`, `world_nether`) or the protocol's (`overworld`) */
    readonly world: string;
    readonly resultItem: Pick<Item, 'type' | 'name'>;
}

/**
 * The key of an item a shop sells
 * @param trade - Shop place, world and item
 * @returns Key
 */
function mapArtKey(trade: Readonly<MapArtTrade>): string {
    return [getWorldId(trade.world), trade.x, trade.y, trade.z, trade.resultItem.type, trade.resultItem.name].join('\u0000');
}

/** The pictures of one item a shop sells */
export interface MapArtPictures {
    /** `FILLED_MAP`: every picture seen under its name; `BUNDLE`: one per slot */
    readonly type: string;
    /** Hashes; a bundle's slot nobody sent is undefined (all of them for a bundle a trade window showed) */
    readonly pictures: readonly (string | undefined)[];
    /** A bundle matched by name: pictures of its name hang near the shop, in no known order */
    readonly byName?: true;
}

/** Pictures with a name and the blocks where they hang */
interface NamedArt {
    /** A picture's hash, or a piece's maps */
    readonly hashes: readonly string[];
    readonly places: readonly MapArtPlace[];
}

/** The pictures of the index by shop item, and the named ones for bundles nobody linked */
export interface MapArtLookup {
    /** Pictures by {@link mapArtKey} */
    readonly items: ReadonlyMap<string, MapArtPictures>;
    /** Named pictures and pieces by {@link nameKey} */
    readonly named: ReadonlyMap<string, readonly NamedArt[]>;
}

/** A bundle is linked by name to pictures of its name that hang this close to its shop (blocks, as the game mod links a map) */
const NAME_DISTANCE = 16;

/**
 * Whether an item type is a bundle, of any colour
 * @param type - Item type as the feed writes it
 * @returns True for `BUNDLE`, `RED_BUNDLE`…
 */
function isBundle(type: string): boolean {
    return type.endsWith('BUNDLE');
}

/**
 * A name as names are compared: case and spaces don't count
 * @param name - A custom name
 * @returns Key, empty for no name
 */
function nameKey(name: string): string {
    return name.trim().replaceAll(/\s+/gu, ' ').toLowerCase();
}

/**
 * The named pictures and pieces, with where they hang
 * @param index - The document, already validated
 * @returns Them by name
 */
function indexNames(index: Readonly<MapArtIndex>): ReadonlyMap<string, readonly NamedArt[]> {
    const named = new Map<string, NamedArt[]>();
    const add = (name: string, art: NamedArt): void => {
        const key = nameKey(name);
        if (key !== '') { named.set(key, [...(named.get(key) ?? []), art]); }
    };
    for (const { hash, name, seen, places } of index.gallery) {
        add(name, { hashes: [hash], places: seen ? [...places, seen] : places });
    }
    for (const { name, seen, places, piece } of readPieces(index)) {
        add(name, { hashes: piece.cells.flatMap(cell => (cell ? [cell.hash] : [])), places: seen ? [...places, seen] : places });
    }
    return named;
}

/**
 * Index the pictures by shop place and item: a filled map with pictures, a
 * bundle a trade window showed even without them
 * @param index - The document, already validated
 * @returns Lookup for {@link findMapArt}
 */
export function buildMapArtLookup(index: Readonly<MapArtIndex>): MapArtLookup {
    const items = new Map<string, MapArtPictures>();
    for (const shop of index.shops) {
        for (const item of shop.items) {
            const pictures = item.pictures.map(hash => hash ?? undefined);
            if (isBundle(item.type) || pictures.some(hash => hash !== undefined)) {
                items.set(mapArtKey({ ...shop, resultItem: item }), { type: item.type, pictures });
            }
        }
    }
    return { items, named: indexNames(index) };
}

/**
 * Whether a place is within {@link NAME_DISTANCE} of a shop
 * @param place - Where a picture hangs
 * @param shop - The shop
 * @returns True when close, in the same world
 */
function isNear(place: MapArtPlace, shop: Readonly<MapArtTrade>): boolean {
    return getWorldId(place.world) === getWorldId(shop.world)
        && Math.hypot(place.x - shop.x, place.y - shop.y, place.z - shop.z) <= NAME_DISTANCE;
}

/**
 * The pictures of a bundle's name that hang near its shop
 * @param lookup - From {@link buildMapArtLookup}
 * @param trade - A trade that gives a bundle
 * @returns Their hashes, once each
 */
function namedNear(lookup: MapArtLookup, trade: Readonly<MapArtTrade>): readonly string[] {
    const near = (lookup.named.get(nameKey(trade.resultItem.name)) ?? []).filter(art => art.places.some(place => isNear(place, trade)));
    return [...new Set(near.flatMap(art => art.hashes))];
}

/**
 * The pictures of what a trade gives, when it is map art somebody sent from
 * the game. A bundle nobody sent pictures of takes those of its name that
 * hang near its shop
 * @param lookup - From {@link buildMapArtLookup}
 * @param trade - The trade: shop place and received item
 * @returns Its pictures, or undefined
 *
 * @example
 * findMapArt(lookup, { x: -56, y: 66, z: 55, world: 'world', resultItem: { type: 'FILLED_MAP', name: 'Sunset' } })
 * // { type: 'FILLED_MAP', pictures: ['ed5e…'] }
 */
export function findMapArt(lookup: MapArtLookup, trade: Readonly<MapArtTrade>): MapArtPictures | undefined {
    const found = lookup.items.get(mapArtKey(trade));
    if (!isBundle(trade.resultItem.type) || found?.pictures.some(hash => hash !== undefined)) { return found; }
    const named = namedNear(lookup, trade);
    return named.length > 0 ? { type: trade.resultItem.type, pictures: named, byName: true } : found;
}

/** A block where a picture was seen; `at` (unix seconds) when it was last reported, for an item frame */
export interface MapArtPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly at?: number | undefined;
}

/** A picture in the Map Art page: one map, or a larger picture of several */
export interface GalleryPicture {
    /** The picture's hash, or a piece's key */
    readonly hash: string;
    /** The map's custom name; empty for none */
    readonly name: string;
    /** Where a player last saw it: a frame, or where they carried it */
    readonly seen?: MapArtPlace | undefined;
    /** The item frames it hangs in, newest first */
    readonly places: readonly MapArtPlace[];
    /** Last sent, unix seconds */
    readonly at: number;
    /** First found, unix seconds: a larger picture's earliest map */
    readonly first: number;
    /** The trades that sell it (for a piece, any of its maps), those in stock first */
    readonly sales: readonly Trade[];
    /** A larger picture: its maps' layout */
    readonly piece?: MapArtPiece | undefined;
}

/** The layout of a larger picture */
export interface MapArtPiece {
    readonly width: number;
    readonly height: number;
    /** Row by row from the top left: a picture's hash and its quarter turns clockwise, or undefined for an empty frame */
    readonly cells: readonly ({ readonly hash: string; readonly rotation: number } | undefined)[];
}

/**
 * The maps a photo shows: a picture itself, or a larger picture's maps in its order
 * @param picture - The photo
 * @returns Their hashes, once each
 */
export function photoMaps(picture: GalleryPicture): readonly string[] {
    return picture.piece ? [...new Set(picture.piece.cells.flatMap(cell => (cell ? [cell.hash] : [])))] : [picture.hash];
}

/**
 * The published pieces as layouts
 * @param index - The document, already validated
 * @returns Its pieces, newest first, with their name, places and time, and no sales yet
 */
function readPieces(index: Readonly<MapArtIndex>): readonly (GalleryPicture & { readonly piece: MapArtPiece })[] {
    const firsts = new Map(index.gallery.map(entry => [entry.hash, entry.first ?? entry.at]));
    return index.pieces.map(({ key, name, seen, places, at, width, height, cells }) => ({
        name, seen, places, at,
        first: Math.min(at, ...cells.flatMap(cell => (cell ? [firsts.get(cell[0]) ?? at] : []))),
        hash: key,
        sales: [],
        piece: { width, height, cells: cells.map(cell => (cell ? { hash: cell[0], rotation: cell[1] } : undefined)) },
    }));
}

/**
 * The larger picture a map is part of, when players saw it on a wall with others
 * @param index - The document, already validated
 * @param hashes - The map's pictures
 * @returns The newest piece holding one of them, or undefined
 */
export function findPiece(index: Readonly<MapArtIndex>, hashes: readonly (string | undefined)[]): (GalleryPicture & { readonly piece: MapArtPiece }) | undefined {
    const wanted = new Set(hashes);
    return withoutParts(readPieces(index)).find(({ piece }) => piece.cells.some(cell => cell !== undefined && wanted.has(cell.hash)));
}

/**
 * The maps of a piece
 * @param piece - Its layout
 * @returns Their hashes
 */
function mapsOf(piece: MapArtPiece): ReadonlySet<string> {
    return new Set(piece.cells.flatMap(cell => (cell ? [cell.hash] : [])));
}

/**
 * Leave out pieces that are part of a bigger one: all their maps are in a
 * piece with more maps (a wall's column, found before the whole wall). Of
 * pieces with the same maps, the newest stays
 * @param pieces - The pieces, newest first
 * @returns The ones to show
 */
function withoutParts<T extends { readonly piece: MapArtPiece }>(pieces: readonly T[]): readonly T[] {
    const sets = pieces.map(({ piece }) => mapsOf(piece));
    return pieces.filter((_entry, index) => {
        const own = sets[index] ?? new Set<string>();
        return !sets.some((other, at) => at !== index && [...own].every(hash => other.has(hash))
            && (other.size > own.size || at < index));
    });
}

/**
 * The trades that sell any of some pictures, once each, those in stock first
 * @param sales - The trades by picture hash
 * @param hashes - The pictures
 * @returns The trades
 */
function salesOf(sales: ReadonlyMap<string, readonly Trade[]>, hashes: readonly string[]): readonly Trade[] {
    const trades = [...new Set(hashes.flatMap(hash => sales.get(hash) ?? []))];
    return [...trades.filter(trade => isTradable(trade)), ...trades.filter(trade => !isTradable(trade))];
}

/**
 * The Map Art page's pictures: every published picture, newest first, with
 * the trades that sell it. A larger picture is one entry, and its maps aren't
 * listed on their own
 * @param index - The document, already validated
 * @param trades - The trades on sale now
 * @param lookup - The index's lookup, when the caller keeps one (it is the costly part: built here otherwise)
 * @returns The pictures
 */
export function buildGallery(index: Readonly<MapArtIndex>, trades: readonly Trade[], lookup: MapArtLookup = buildMapArtLookup(index)): readonly GalleryPicture[] {
    const sales = new Map<string, Trade[]>();
    for (const trade of trades) {
        for (const hash of new Set(findMapArt(lookup, trade)?.pictures)) {
            if (hash === undefined) { continue; }
            const selling = sales.get(hash);
            if (selling) { selling.push(trade); } else { sales.set(hash, [trade]); }
        }
    }
    const pieces = layoutOf(index).pieces.map(entry => ({
        ...entry,
        sales: salesOf(sales, entry.piece.cells.flatMap(cell => (cell ? [cell.hash] : []))),
    }));
    const { inPieces } = layoutOf(index);
    const pictures = index.gallery
        .filter(({ hash }) => !inPieces.has(hash))
        .map(({ hash, name, seen, places, at, first }) => ({ hash, name, seen, places, at, first: first ?? at, sales: salesOf(sales, [hash]) }));
    return [...pieces, ...pictures].toSorted((a, b) => b.at - a.at);
}

/**
 * A picture as the galleries' filter sees it: a filled map with its name,
 * in the shops when a trade of the search sells it
 * @param picture - The picture, with the sales the search's trades make
 * @returns Its entry
 */
export function pictureEntry(picture: GalleryPicture): GalleryEntry {
    return {
        text: picture.name,
        stacks: [{ type: 'FILLED_MAP', name: picture.name, amount: 1 }],
        sold: picture.sales.length > 0,
        wanted: false,
    };
}

/** The search that lists a picture's trades */
export interface SalesSearch {
    /** The item's exact name */
    readonly name: string;
    /** Its one shop, when all its trades are there: a plain bundle's name finds every bundle of its colour */
    readonly shop: ShopFilter | undefined;
}

/**
 * The search that lists a picture's trades: the name its shops sell it under
 * most often (a shop may name a picture otherwise than its sender), in its
 * shop when they all are in one
 * @param picture - The picture, with its sales
 * @returns The search, or undefined when nobody sells it
 */
export function salesSearch(picture: Pick<GalleryPicture, 'sales'>): SalesSearch | undefined {
    const counts = new Map<string, number>();
    for (const { resultName } of picture.sales) { counts.set(resultName, (counts.get(resultName) ?? 0) + 1); }
    let name: string | undefined;
    for (const [candidate, count] of counts) {
        if (name === undefined || count > (counts.get(name) ?? 0)) { name = candidate; }
    }
    if (name === undefined) { return undefined; }
    const shops = new Set(picture.sales.map(({ shopOwner, shopName }) => JSON.stringify([shopOwner?.toLowerCase(), shopName])));
    const [first] = picture.sales;
    const owner = first?.shopOwner;
    return { name, shop: shops.size === 1 && owner ? { owner, shop: first.shopName } : undefined };
}

/**
 * How many trades sell a picture, in words
 * @param picture - The picture, with its sales
 * @returns e.g. "2 trades"
 */
export function describeSales(picture: Pick<GalleryPicture, 'sales'>): string {
    const count = picture.sales.length;
    return `${String(count)} ${count === 1 ? 'trade' : 'trades'}`;
}

/** The larger pictures of an index, and the maps they hold */
interface GalleryLayout {
    readonly pieces: readonly (GalleryPicture & { readonly piece: MapArtPiece })[];
    readonly inPieces: ReadonlySet<string>;
}

/** The layout of each index seen: it depends on the index alone, and the gallery is built again at every search */
const layouts = new WeakMap<Readonly<MapArtIndex>, GalleryLayout>();

/**
 * The larger pictures of an index (none part of another) and the maps they hold, worked out once per index
 * @param index - The document
 * @returns Its layout
 */
function layoutOf(index: Readonly<MapArtIndex>): GalleryLayout {
    const known = layouts.get(index);
    if (known) { return known; }
    const pieces = withoutParts(readPieces(index));
    const layout = { pieces, inPieces: new Set(pieces.flatMap(({ piece }) => piece.cells.flatMap(cell => (cell ? [cell.hash] : [])))) };
    layouts.set(index, layout);
    return layout;
}

/** What a place outside the overworld adds after its coordinates */
const WORLD_SUFFIXES: Readonly<Record<string, string>> = { the_nether: ' in the Nether', the_end: ' in the End' };

/**
 * A place as the page says it
 * @param place - The block
 * @returns e.g. "812, 70, −1204", "13, 79, −96 in the Nether"
 */
export function describePlace(place: MapArtPlace): string {
    const coordinates = [place.x, place.y, place.z].map(value => String(value).replace('-', '\u2212')).join(', ');
    return `${coordinates}${WORLD_SUFFIXES[getWorldId(place.world)] ?? ''}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const DAY_SECONDS = 86_400;

/**
 * The day of a time, as the page says it: the index gives the day only (its
 * start, UTC), so the page never says more than the day
 * @param at - A time in that day (unix seconds)
 * @param now - Current time (unix seconds)
 * @returns "today", "yesterday", "9 Dec", or "9 Dec 2025" in another year
 */
export function describeDay(at: number, now: number): string {
    const day = Math.floor(at / DAY_SECONDS);
    const today = Math.floor(now / DAY_SECONDS);
    if (day >= today) { return 'today'; }
    if (day === today - 1) { return 'yesterday'; }
    const date = new Date(day * DAY_SECONDS * 1000);
    const year = date.getUTCFullYear() === new Date(now * 1000).getUTCFullYear() ? '' : ` ${String(date.getUTCFullYear())}`;
    return `${String(date.getUTCDate())} ${MONTHS[date.getUTCMonth()] ?? ''}${year}`;
}
