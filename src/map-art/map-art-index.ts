/**
 * The map art index (ADR-049, docs/map-art.md): which items of which shops
 * have pictures, as `GET /map-art` of the history Worker serves it, and
 * finding a trade's pictures in it. Pure; only lazy code imports it.
 *
 * @module map-art/map-art-index
 */

import * as v from 'valibot';

import { getWorldId } from '../map/worlds.js';
import type { Item } from '../types.js';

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
