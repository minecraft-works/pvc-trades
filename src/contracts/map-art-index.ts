/**
 * The map art index (ADR-049, docs/map-art.md "Index"): the document `GET
 * /map-art` of the history Worker serves, with which items of which shops
 * have pictures, every published picture and the larger pictures. A
 * contract (ADR-051): the history Worker writes it, the page and the game
 * mod read it; finding a trade's pictures in it is map-art/map-art-index.ts.
 *
 * @module contracts/map-art-index
 */

import * as v from 'valibot';

/*
 * No imports of the other contracts: the Map Art page's chunk would then
 * share a chunk with device sync's, and the initial bundle would name it
 * (ADR-021). contract-examples.test.ts checks the copies below.
 */

/** A picture's SHA-256, lowercase hex (`PictureHash` of primitives.ts) */
const PictureHash = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));

/** Most frames across or down of a larger picture (`SYNC_LIMITS.MAX_PIECE_SIDE`) */
const MAX_PIECE_SIDE = 16;

const Coordinate = v.pipe(v.number(), v.safeInteger());

/** Where a player saw a picture */
const SeenSchema = v.looseObject({ x: Coordinate, y: Coordinate, z: Coordinate, world: v.string() });

/** Unix seconds */
const Time = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** The item frames a picture hangs in, newest first; an index from before them has none */
const PlacesSchema = v.optional(v.array(v.looseObject({ x: Coordinate, y: Coordinate, z: Coordinate, world: v.string(), at: Time })), []);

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
            pictures: v.array(v.nullable(PictureHash)),
        })),
    })),
    /** Every published picture, newest first; an index from before the gallery has none */
    gallery: v.optional(v.array(v.looseObject({
        hash: PictureHash,
        name: v.optional(v.string(), ''),
        seen: v.optional(SeenSchema),
        places: PlacesSchema,
        /** Last sent, unix seconds */
        at: Time,
        /** First found, unix seconds; an index from before it has none */
        first: v.optional(Time),
    })), []),
    /** Larger pictures: maps seen side by side on a wall; an index from before them has none */
    pieces: v.optional(v.array(v.pipe(
        v.looseObject({
            key: PictureHash,
            name: v.optional(v.string(), ''),
            seen: v.optional(SeenSchema),
            places: PlacesSchema,
            at: Time,
            width: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PIECE_SIDE)),
            height: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PIECE_SIDE)),
            cells: v.array(v.nullable(v.strictTuple([PictureHash, v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(3))]))),
        }),
        v.check(({ width, height, cells }) => cells.length === width * height),
    )), []),
});

export type MapArtIndex = v.InferOutput<typeof MapArtIndexSchema>;
