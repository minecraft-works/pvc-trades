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
        seen: v.optional(v.looseObject({ x: Coordinate, y: Coordinate, z: Coordinate, world: v.string() })),
        /** Last sent, unix seconds */
        at: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    })), []),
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

/** A picture in the Map Art gallery */
export interface GalleryPicture {
    readonly hash: string;
    /** The map's custom name; empty for none */
    readonly name: string;
    /** Where a player last saw it */
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string } | undefined;
    /** Last sent, unix seconds */
    readonly at: number;
    /** A trade that sells it, in stock when one is */
    readonly sale?: Trade | undefined;
}

/**
 * The gallery: every published picture, newest first, with a trade that sells it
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
    return index.gallery.map(({ hash, name, seen, at }) => ({ hash, name, seen, at, sale: sales.get(hash) }));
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
