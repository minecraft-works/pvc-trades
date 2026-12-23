/**
 * Map art the game mod reports to the sync Worker (ADR-049, docs/map-art.md,
 * docs/sync-protocol.md "What the mod does"): pictures (`POST /map-art`),
 * larger pictures (`/piece`), where they hang (`/seen`), bundles of maps a
 * trade window shows (`/bundles`), and the groups and stacks a trusted player's browser
 * makes by hand (`/groups`, `/stacks`). A contract (ADR-051), shared by the sync Worker
 * and the website's Arrange mode.
 *
 * @module contracts/map-art-reports
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Integer, Name128, PictureHash, WORLD_IDS, type WorldId } from './primitives.js';

/** Item types that carry map art: a filled map, or a bundle of them, of any colour (`BUNDLE`, `RED_BUNDLE`) */
const MAP_ART_TYPE: Readonly<RegExp> = /^(?:FILLED_MAP|(?:[A-Z]+_)*BUNDLE)$/u;

/**
 * Whether a map art item is a bundle, which holds its maps in slots
 * @param type - Item type as the feed writes it
 * @returns True for a bundle of any colour
 */
export function isBundleType(type: string): boolean {
    return type.endsWith('BUNDLE');
}

/** Most base64 characters of a picture: 16,384 bytes that don't compress, deflated and encoded */
const MAX_COLORS_CHARS = 24_000;

/** A block in a world */
const MapPlaceSchema = v.object({ x: BlockXZ, y: BlockY, z: BlockXZ, world: v.picklist(WORLD_IDS) });

/** How a player saw a picture: in an item frame, in their inventory or in a trade window */
const MAP_SEEN_KINDS = ['frame', 'inventory', 'trade'] as const;

/** Where a player saw a picture; only a frame's place is where others can see it too */
const SeenPlaceSchema = v.object({ ...MapPlaceSchema.entries, kind: v.optional(v.picklist(MAP_SEEN_KINDS)) });

/**
 * Body of `POST /map-art`: one map art picture. Linking it to a listed
 * shop's item (`x`, `y`, `z`, `world`, `item`, and `part`/`parts` for a
 * bundle) is optional; a picture without a link says where it was `seen`.
 */
export const MapArtReportSchema = v.pipe(
    v.object({
        /** The listed shop's place, as the shop deals give it (with `item`, or none of them) */
        x: v.optional(BlockXZ),
        y: v.optional(BlockY),
        z: v.optional(BlockXZ),
        world: v.optional(v.picklist(WORLD_IDS)),
        /** What the shop sells, as the feed writes it */
        item: v.optional(v.object({ type: v.pipe(v.string(), v.regex(MAP_ART_TYPE)), name: v.optional(Name128, '') })),
        /** A bundle's slot (0 first), and how many maps the bundle holds; neither for a filled map */
        part: v.optional(v.pipe(Integer, v.minValue(0), v.maxValue(SYNC_LIMITS.MAX_BUNDLE_MAPS - 1))),
        parts: v.optional(v.pipe(Integer, v.minValue(1), v.maxValue(SYNC_LIMITS.MAX_BUNDLE_MAPS))),
        /** The map's own custom name as plain text; empty for none */
        name: v.optional(Name128, ''),
        /** Where the player saw it: the item frame's block, or the player's for a map in the inventory or a trade window */
        seen: v.optional(SeenPlaceSchema),
        map: v.object({
            /** The map id in the game */
            id: v.pipe(Integer, v.minValue(0)),
            /** Base64 of the 16,384 map colour indices, raw deflate */
            colors: v.pipe(v.string(), v.minLength(4), v.maxLength(MAX_COLORS_CHARS), v.regex(/^[A-Za-z0-9+/]+={0,2}$/u)),
        }),
    }),
    v.check(({ x, y, z, world, item }) => {
        const given = [x, y, z, world, item].filter(value => value !== undefined).length;
        return given === 0 || given === 5;
    }, 'a link has the shop\'s place and item, or none of them'),
    v.check(({ item, part, parts }) => (item !== undefined && isBundleType(item.type)
        ? part !== undefined && parts !== undefined && part < parts
        : part === undefined && parts === undefined), 'a bundle has a part and parts, anything else neither'),
    v.check(({ item, seen }) => item !== undefined || seen !== undefined, 'a picture without a link says where it was seen'),
);

export type MapArtReport = v.InferOutput<typeof MapArtReportSchema>;

/** One frame of a piece: its picture and how far it is turned, in quarter turns clockwise as seen; null for an empty frame */
const PieceCellSchema = v.nullable(v.object({ hash: PictureHash, rotation: v.pipe(Integer, v.minValue(0), v.maxValue(3)) }));

/**
 * Body of `POST /map-art/piece`: a larger picture made of maps in item
 * frames side by side on one wall, as the player saw it. Its maps are sent
 * first with `POST /map-art`; this only lays them out.
 */
export const MapArtPieceSchema = v.pipe(
    v.object({
        /** The name its maps carry most; empty for none */
        name: v.optional(Name128, ''),
        /** The top-left frame's block; a layout arranged by hand in a trusted account's browser may have none */
        seen: v.optional(MapPlaceSchema),
        width: v.pipe(Integer, v.minValue(1), v.maxValue(SYNC_LIMITS.MAX_PIECE_SIDE)),
        height: v.pipe(Integer, v.minValue(1), v.maxValue(SYNC_LIMITS.MAX_PIECE_SIDE)),
        /** Row by row from the top left, as seen facing the wall */
        cells: v.array(PieceCellSchema),
    }),
    v.check(({ width, height, cells }) => cells.length === width * height, 'cells holds width × height frames'),
    v.check(({ cells }) => cells.filter(cell => cell !== null).length >= 2, 'a piece has at least two maps'),
);

export type MapArtPiece = v.InferOutput<typeof MapArtPieceSchema>;

/**
 * Body of `POST /map-art/seen`: item frames where the player saw pictures and
 * larger pictures that are on the website already, so the page can say where
 * each can be seen. Sent only for a place more than `PLACE_NEAR_BLOCKS` from
 * the places sent before for that picture
 */
export const MapArtSeenSchema = v.pipe(
    v.object({
        /** Pictures, by hash: the frame's block */
        pictures: v.optional(v.array(v.object({ hash: PictureHash, seen: MapPlaceSchema })), []),
        /** Larger pictures, by key: the top-left frame's block */
        pieces: v.optional(v.array(v.object({ key: PictureHash, seen: MapPlaceSchema })), []),
    }),
    v.check(({ pictures, pieces }) => pictures.length + pieces.length >= 1, 'at least one place'),
    v.check(({ pictures, pieces }) => pictures.length + pieces.length <= SYNC_LIMITS.MAX_SEEN_PLACES, 'too many places'),
);

export type MapArtSeen = v.InferOutput<typeof MapArtSeenSchema>;

/** A group of map art made by hand: its id, chosen by the browser that made it */
const MapArtGroupIdSchema = v.pipe(v.string(), v.regex(/^[\w-]{8,32}$/u));

/**
 * Body of `POST /map-art/groups` (a trusted account's browser, ADR-049 section
 * 15): put maps in a group made by hand (made if new), or without `to`
 * back to the automatic grouping by colour
 */
export const MapArtGroupMoveSchema = v.object({
    maps: v.pipe(v.array(PictureHash), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_GROUP_MAPS), v.check(maps => new Set(maps).size === maps.length, 'each map once')),
    to: v.optional(MapArtGroupIdSchema),
});

export type MapArtGroupMove = v.InferOutput<typeof MapArtGroupMoveSchema>;

/** A photo set apart by hand: it stands alone, whatever it looks like */
export const MAP_ART_APART = 'apart';

/**
 * Body of `POST /map-art/stacks` (a trusted account's browser, ADR-049 section
 * 17): stack photos (a picture's hash, or a larger picture's key) by hand,
 * `to` a stack made by hand (made if new) or `apart` to set each apart;
 * without `to`, back to the automatic stacks of near copies
 */
export const MapArtStackMoveSchema = v.object({
    photos: v.pipe(v.array(PictureHash), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_STACK_PHOTOS), v.check(photos => new Set(photos).size === photos.length, 'each photo once')),
    to: v.optional(v.union([MapArtGroupIdSchema, v.literal(MAP_ART_APART)])),
});

export type MapArtStackMove = v.InferOutput<typeof MapArtStackMoveSchema>;

/**
 * Body of `POST /map-art/bundles`: the bundles of filled maps a listed shop's
 * trade window offers, and how many maps each holds, whether or not their
 * pictures are known, so the page can tell a bundle of map art from any other
 */
export const MapArtBundlesSchema = v.object({
    /** The listed shop's place, as the shop deals give it */
    x: BlockXZ,
    y: BlockY,
    z: BlockXZ,
    world: v.picklist(WORLD_IDS),
    bundles: v.pipe(
        v.array(v.object({
            /** As the feed writes it: `BUNDLE`, `RED_BUNDLE`… */
            type: v.pipe(v.string(), v.check(isBundleType, 'a bundle'), v.regex(MAP_ART_TYPE)),
            name: v.optional(Name128, ''),
            /** The filled maps it holds: its slots */
            maps: v.pipe(Integer, v.minValue(1), v.maxValue(SYNC_LIMITS.MAX_BUNDLE_MAPS)),
        })),
        v.minLength(1),
        v.maxLength(SYNC_LIMITS.MAX_SHOP_TRADES),
    ),
});

export type MapArtBundles = v.InferOutput<typeof MapArtBundlesSchema>;

/** The listed shop's item a picture shows */
export interface MapArtLink {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: WorldId;
    readonly type: string;
    readonly name: string;
    /** A bundle's slot, and the maps it holds */
    readonly part?: number | undefined;
    readonly parts?: number | undefined;
}

/**
 * The shop's item a report links its picture to
 * @param report - A valid report
 * @returns The link, or undefined for a picture sent on its own
 */
export function mapArtLink(report: Readonly<MapArtReport>): MapArtLink | undefined {
    const { x, y, z, world, item, part, parts } = report;
    if (x === undefined || y === undefined || z === undefined || world === undefined || item === undefined) { return undefined; }
    return { x, y, z, world, part, parts, type: item.type, name: item.name };
}
