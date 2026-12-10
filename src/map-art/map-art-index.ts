/**
 * The map art index (ADR-049, docs/map-art.md): which items of which shops
 * have pictures, as `GET /map-art` of the history Worker serves it, and
 * finding a trade's pictures in it. Pure; only lazy code imports it.
 *
 * @module map-art/map-art-index
 */

import * as v from 'valibot';

import { isTradable } from '../library.js';
import { getWorldId } from '../map/worlds.js';
import type { Item, Trade } from '../types.js';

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

/** A picture's SHA-256 in lowercase hex */
const HashSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));

const Coordinate = v.pipe(v.number(), v.safeInteger());

/** Where a player saw a picture */
const SeenSchema = v.looseObject({ x: Coordinate, y: Coordinate, z: Coordinate, world: v.string() });

/** Unix seconds */
const Time = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Most frames across or down of a larger picture (`MAX_PIECE_SIDE` of the sync protocol) */
const MAX_PIECE_SIDE = 16;

/** The document of `GET /map-art`; a reader ignores fields it doesn't know */
export const MapArtIndexSchema = v.looseObject({
    v: v.literal(1),
    shops: v.array(v.looseObject({
        x: Coordinate,
        y: Coordinate,
        z: Coordinate,
        world: v.string(),
        items: v.array(v.looseObject({
            type: v.string(),
            name: v.optional(v.string(), ''),
            pictures: v.array(v.nullable(HashSchema)),
        })),
    })),
    /** Every published picture, newest first; an index from before the gallery has none */
    gallery: v.optional(v.array(v.looseObject({
        hash: HashSchema,
        name: v.optional(v.string(), ''),
        seen: v.optional(SeenSchema),
        /** Last sent, unix seconds */
        at: Time,
    })), []),
    /** Larger pictures: maps seen side by side on a wall; an index from before them has none */
    pieces: v.optional(v.array(v.pipe(
        v.looseObject({
            key: HashSchema,
            name: v.optional(v.string(), ''),
            seen: v.optional(SeenSchema),
            at: Time,
            width: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PIECE_SIDE)),
            height: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PIECE_SIDE)),
            cells: v.array(v.nullable(v.strictTuple([HashSchema, v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(3))]))),
        }),
        v.check(({ width, height, cells }) => cells.length === width * height),
    )), []),
});

export type MapArtIndex = v.InferOutput<typeof MapArtIndexSchema>;

/** The pictures of one item a shop sells */
export interface MapArtPictures {
    /** `FILLED_MAP`: every picture seen under its name; `BUNDLE`: one per slot */
    readonly type: string;
    /** Hashes; a bundle's slot nobody sent is undefined */
    readonly pictures: readonly (string | undefined)[];
}

/** Pictures by {@link mapArtKey} */
export type MapArtLookup = ReadonlyMap<string, MapArtPictures>;

/**
 * Index the pictures by shop place and item
 * @param index - The document, already validated
 * @returns Lookup for {@link findMapArt}
 */
export function buildMapArtLookup(index: Readonly<MapArtIndex>): MapArtLookup {
    const lookup = new Map<string, MapArtPictures>();
    for (const shop of index.shops) {
        for (const item of shop.items) {
            const pictures = item.pictures.map(hash => hash ?? undefined);
            if (pictures.some(hash => hash !== undefined)) {
                lookup.set(mapArtKey({ ...shop, resultItem: item }), { type: item.type, pictures });
            }
        }
    }
    return lookup;
}

/**
 * The pictures of what a trade gives, when it is map art somebody sent from the game
 * @param lookup - From {@link buildMapArtLookup}
 * @param trade - The trade: shop place and received item
 * @returns Its pictures, or undefined
 *
 * @example
 * findMapArt(lookup, { x: -56, y: 66, z: 55, world: 'world', resultItem: { type: 'FILLED_MAP', name: 'Sunset' } })
 * // { type: 'FILLED_MAP', pictures: ['ed5e…'] }
 */
export function findMapArt(lookup: MapArtLookup, trade: Readonly<MapArtTrade>): MapArtPictures | undefined {
    return lookup.get(mapArtKey(trade));
}

/** A picture in the Map Art gallery: one map, or a larger picture of several */
export interface GalleryPicture {
    /** The picture's hash, or a piece's key */
    readonly hash: string;
    /** The map's custom name; empty for none */
    readonly name: string;
    /** Where a player last saw it */
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string } | undefined;
    /** Last sent, unix seconds */
    readonly at: number;
    /** A trade that sells it (for a piece, one of its maps), in stock when one is */
    readonly sale?: Trade | undefined;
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
 * The published pieces as layouts
 * @param index - The document, already validated
 * @returns Its pieces, newest first, with their name, place and time
 */
function readPieces(index: Readonly<MapArtIndex>): readonly (GalleryPicture & { readonly piece: MapArtPiece })[] {
    return index.pieces.map(({ key, name, seen, at, width, height, cells }) => ({
        name, seen, at,
        hash: key,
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
    return readPieces(index).find(({ piece }) => piece.cells.some(cell => cell !== undefined && wanted.has(cell.hash)));
}

/**
 * The gallery: every published picture, newest first, with a trade that sells
 * it. A larger picture is one entry, and its maps aren't listed on their own
 * @param index - The document, already validated
 * @param trades - The trades on sale now
 * @returns The pictures
 */
export function buildGallery(index: Readonly<MapArtIndex>, trades: readonly Trade[]): readonly GalleryPicture[] {
    const lookup = buildMapArtLookup(index);
    const sales = new Map<string, Trade>();
    for (const trade of trades) {
        for (const hash of findMapArt(lookup, trade)?.pictures ?? []) {
            if (hash === undefined) { continue; }
            const known = sales.get(hash);
            if (!known || (!isTradable(known) && isTradable(trade))) { sales.set(hash, trade); }
        }
    }
    const pieces = readPieces(index).map((entry) => {
        const sold = entry.piece.cells.map(cell => cell && sales.get(cell.hash)).filter(trade => trade !== undefined);
        return { ...entry, sale: sold.find(trade => isTradable(trade)) ?? sold[0] };
    });
    const inPieces = new Set(pieces.flatMap(({ piece }) => piece.cells.flatMap(cell => (cell ? [cell.hash] : []))));
    const pictures = index.gallery
        .filter(({ hash }) => !inPieces.has(hash))
        .map(({ hash, name, seen, at }) => ({ hash, name, seen, at, sale: sales.get(hash) }));
    return [...pieces, ...pictures].toSorted((a, b) => b.at - a.at);
}

/** What a place outside the overworld adds after its coordinates */
const WORLD_SUFFIXES: Readonly<Record<string, string>> = { the_nether: ' in the Nether', the_end: ' in the End' };

/**
 * Where a picture was seen, as a row says it
 * @param seen - Its place, if known
 * @returns e.g. "Seen at 812, 70, −1204", "… in the Nether", or '' when unknown
 */
export function describeSeen(seen: GalleryPicture['seen']): string {
    if (!seen) { return ''; }
    const place = [seen.x, seen.y, seen.z].map(value => String(value).replace('-', '\u2212')).join(', ');
    return `Seen at ${place}${WORLD_SUFFIXES[getWorldId(seen.world)] ?? ''}`;
}

/**
 * How long ago a picture was sent, roughly
 * @param at - When (unix seconds)
 * @param now - Current time (unix seconds)
 * @returns e.g. "just now", "5 minutes ago", "3 days ago"
 */
export function describeAge(at: number, now: number): string {
    const minutes = Math.max(0, Math.floor((now - at) / 60));
    const units: readonly (readonly [number, string])[] = [[60 * 24 * 30, 'month'], [60 * 24, 'day'], [60, 'hour'], [1, 'minute']];
    const unit = units.find(([size]) => minutes >= size);
    if (!unit) { return 'just now'; }
    const count = Math.floor(minutes / unit[0]);
    return `${String(count)} ${unit[1]}${count === 1 ? '' : 's'} ago`;
}
