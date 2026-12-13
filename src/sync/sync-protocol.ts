/**
 * The device sync protocol, version 1 (ADR-045, docs/sync-protocol.md):
 * collections, their values, the WebSocket messages and the HTTP bodies,
 * with their limits. Shared by the web client (src/sync) and the sync Worker
 * (workers/sync), and checked against the examples in
 * docs/sync-protocol/examples, which the game mod's repository uses too.
 * Only lazy code imports it (ADR-021).
 *
 * Compatibility promise: a server keeps accepting version 1 clients; a change
 * that breaks them gets a new `v` in `hello`.
 *
 * @module sync/sync-protocol
 */

import * as v from 'valibot';

/** Version a client sends in `hello` */
export const SYNC_PROTOCOL_VERSION = 1;

/** Limits of the protocol; the Worker enforces them, clients stay within them */
export const SYNC_LIMITS = {
    /** Largest WebSocket message or HTTP body, in bytes */
    MAX_MESSAGE_BYTES: 16_384,
    /** Most operations in one `ops` message */
    MAX_OPS_PER_MESSAGE: 100,
    /** Longest entry key (a trade key) */
    MAX_KEY_CHARS: 200,
    /** Largest entry value, in bytes of JSON */
    MAX_VALUE_BYTES: 1024,
    /** Largest route value: every cart key (60 of up to 200 characters) in visiting order */
    MAX_ROUTE_VALUE_BYTES: 12_288,
    /** Most devices (browsers and mods) of an account */
    MAX_DEVICES: 10,
    /** Longest device name */
    MAX_DEVICE_NAME_CHARS: 40,
    /** A device's `presence` messages faster than this are dropped (four a second) */
    PRESENCE_MIN_INTERVAL_MS: 250,
    /** A pairing code works this long, and once */
    PAIRING_CODE_TTL_MS: 5 * 60 * 1000,
    /** Characters of a pairing code */
    PAIRING_CODE_LENGTH: 8,
    /** Deleted entries are remembered this long, so a device that was away gets the deletion */
    TOMBSTONE_TTL_MS: 30 * 24 * 60 * 60 * 1000,
    /** An account nobody used for this long is deleted */
    ACCOUNT_TTL_MS: 365 * 24 * 60 * 60 * 1000,
    /** Longest Minecraft player name in `presence` */
    MAX_PLAYER_CHARS: 16,
    /** Most trades of a shop the game mod reports (`POST /shops`) */
    MAX_SHOP_TRADES: 64,
    /** Largest body of `POST /map-art`: one picture, ~22 kB in base64 when it doesn't compress */
    MAX_MAP_ART_BYTES: 32_768,
    /** Most maps in a bundle of map art (`POST /map-art`), a bundle's slots */
    MAX_BUNDLE_MAPS: 64,
    /** Most frames across or down of a larger picture (`POST /map-art/piece`) */
    MAX_PIECE_SIDE: 16,
    /** Most maps one `POST /map-art/groups` moves: a whole group of the largest pictures */
    MAX_GROUP_MAPS: 1024,
    /** Largest body of `POST /map-art/groups`: its maps' hashes */
    MAX_GROUP_BYTES: 81_920,
    /** Most places in one `POST /map-art/seen` */
    MAX_SEEN_PLACES: 32,
    /** Most places a picture or larger picture keeps; the newest stay */
    MAX_PLACES_PER_PICTURE: 10,
    /** A place this close (blocks, on each axis, same world) to one already known is that place */
    PLACE_NEAR_BLOCKS: 8,
} as const;

/** The collections an account holds */
export const SYNC_COLLECTIONS = ['cart', 'route', 'progress', 'watchlist', 'hidden', 'prefs'] as const;

/** A collection of an account */
export type SyncCollection = (typeof SYNC_COLLECTIONS)[number];

/** Most entries of each collection (deleted ones not counted) */
export const COLLECTION_LIMITS: Readonly<Record<SyncCollection, number>> = {
    cart: 60,
    route: 1,
    progress: 60,
    watchlist: 500,
    hidden: 500,
    prefs: 2,
};

/** The one key of the `route` collection */
export const ROUTE_KEY = 'plan';

/** Kinds of device: a browser, or the game mod */
const DEVICE_KINDS = ['web', 'mod'] as const;

const Integer = v.pipe(v.number(), v.safeInteger());
const Coordinate = v.pipe(v.number(), v.finite());
const Count = v.pipe(Integer, v.minValue(0));
const Name64 = v.pipe(v.string(), v.maxLength(64));
const Name128 = v.pipe(v.string(), v.maxLength(128));
const PlayerName = v.pipe(v.string(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_PLAYER_CHARS));

/** What a device without shop data needs to show a cart entry (the game mod) */
const TradeSnapshotSchema = v.object({
    x: Coordinate,
    y: Coordinate,
    z: Coordinate,
    world: Name64,
    result: Name128,
    resultAmount: Count,
    costs: v.pipe(v.array(v.object({ name: Name128, amount: Count })), v.minLength(1), v.maxLength(2)),
    shop: v.optional(Name64),
    owner: v.optional(Name64),
});

/** A cart entry, keyed by trade key: quantity and the trade as it was added */
export const CartValueSchema = v.object({ q: v.pipe(Count, v.maxValue(9999)), t: TradeSnapshotSchema });

/**
 * The planned route, key `plan`: trade keys of the cart in visiting order,
 * and its mode (ADR-050): `dynamic` (missing: an older device) plans the open
 * stops again from where the player is, keeping the first `fixed` keys (a
 * flip's or chain's steps) first; `static` keeps `order`, collected stops skipped
 */
export const RouteValueSchema = v.object({
    order: v.pipe(v.array(v.pipe(v.string(), v.maxLength(SYNC_LIMITS.MAX_KEY_CHARS))), v.maxLength(COLLECTION_LIMITS.cart)),
    at: Count,
    mode: v.optional(v.picklist(['dynamic', 'static'])),
    fixed: v.optional(v.pipe(Count, v.maxValue(COLLECTION_LIMITS.cart))),
});

/** A collected stop, keyed by trade key; not collected is no entry */
const ProgressValueSchema = v.literal(true);

/** A watched item, keyed by its lowercase name */
export const WatchlistValueSchema = v.object({ addedAt: v.pipe(Integer, v.minValue(1)), alert: v.optional(v.boolean()) });

/** A hidden owner (`owner` only) or shop (`place` is `x,y,z,world`), keyed as `owner:<name>` or `shop:<place>` */
const HiddenValueSchema = v.object({ owner: Name64, name: v.optional(Name128), place: v.optional(v.pipe(v.string(), v.maxLength(100))) });

/** The player name for live navigation and Nearby */
const PlayerPrefSchema = v.pipe(v.string(), v.maxLength(32));

/** Whether the flip alert is on */
const FlipAlertsPrefSchema = v.boolean();

export type TradeSnapshot = v.InferOutput<typeof TradeSnapshotSchema>;
export type CartValue = v.InferOutput<typeof CartValueSchema>;
export type WatchlistValue = v.InferOutput<typeof WatchlistValueSchema>;
export type HiddenValue = v.InferOutput<typeof HiddenValueSchema>;

/**
 * The schema of an entry's value, or undefined for a key the collection doesn't have
 * @param collection - Collection
 * @param key - Entry key
 * @returns Value schema
 */
function valueSchema(collection: SyncCollection, key: string): v.GenericSchema | undefined {
    switch (collection) {
        case 'cart': { return CartValueSchema; }
        case 'route': { return key === ROUTE_KEY ? RouteValueSchema : undefined; }
        case 'progress': { return ProgressValueSchema; }
        case 'watchlist': { return WatchlistValueSchema; }
        case 'hidden': { return HiddenValueSchema; }
        case 'prefs': {
            if (key === 'player') { return PlayerPrefSchema; }
            return key === 'flipAlerts' ? FlipAlertsPrefSchema : undefined;
        }
    }
}

/**
 * Validate an entry's value
 * @param collection - Collection
 * @param key - Entry key
 * @param value - Value as received
 * @returns The value, or undefined when it is not valid for this key
 */
export function parseValue(collection: SyncCollection, key: string, value: unknown): unknown {
    const schema = valueSchema(collection, key);
    if (!schema) { return undefined; }
    const parsed = v.safeParse(schema, value);
    if (!parsed.success) { return undefined; }
    const limit = collection === 'route' ? SYNC_LIMITS.MAX_ROUTE_VALUE_BYTES : SYNC_LIMITS.MAX_VALUE_BYTES;
    return new TextEncoder().encode(JSON.stringify(parsed.output)).byteLength <= limit ? parsed.output : undefined;
}

/** An entry, or an operation on one: a value sets it, no value (or null) deletes it */
const EntrySchema = v.object({
    c: v.picklist(SYNC_COLLECTIONS),
    k: v.pipe(v.string(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_KEY_CHARS)),
    v: v.optional(v.unknown()),
});

/** An entry or operation; `v` undefined deletes */
export interface SyncEntry {
    readonly c: SyncCollection;
    readonly k: string;
    readonly v?: unknown;
}

/**
 * Whether an entry deletes (no value, or null from a JSON library that writes nulls)
 * @param entry - Entry or operation
 * @returns True for a deletion
 */
export function isDeletion(entry: SyncEntry): boolean {
    return entry.v === undefined || entry.v === null;
}

const Revision = Count;
const DeviceId = v.pipe(v.string(), v.regex(/^[\w-]{1,32}$/u));

/** Messages a device sends over the WebSocket */
export const ClientMessageSchema = v.variant('type', [
    v.object({
        type: v.literal('hello'),
        v: v.literal(SYNC_PROTOCOL_VERSION),
        token: v.pipe(v.string(), v.maxLength(100)),
        since: v.optional(Revision),
    }),
    v.object({
        type: v.literal('ops'),
        id: Count,
        ops: v.pipe(v.array(EntrySchema), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_OPS_PER_MESSAGE)),
    }),
    v.object({
        type: v.literal('presence'),
        player: PlayerName,
        x: Coordinate,
        y: Coordinate,
        z: Coordinate,
        world: Name64,
        yaw: v.optional(Coordinate),
    }),
    v.object({ type: v.literal('ping') }),
]);

export type ClientMessage = v.InferOutput<typeof ClientMessageSchema>;

/** Why the server refused something */
const SYNC_ERROR_CODES = ['unauthorized', 'invalid', 'limit', 'too-large', 'hello-first'] as const;

/** Messages the server sends over the WebSocket */
export const ServerMessageSchema = v.variant('type', [
    v.object({
        type: v.literal('welcome'),
        deviceId: DeviceId,
        rev: Revision,
        full: v.boolean(),
        entries: v.array(EntrySchema),
        /** Ids of this device's last `ops` messages that were applied (up to 100): drop them from what is waiting */
        applied: v.pipe(v.array(Count), v.maxLength(100)),
        watchers: Count,
    }),
    v.object({ type: v.literal('changes'), rev: Revision, by: DeviceId, entries: v.array(EntrySchema) }),
    v.object({ type: v.literal('ack'), id: Count, rev: Revision }),
    v.object({
        type: v.literal('presence'),
        deviceId: DeviceId,
        player: PlayerName,
        x: Coordinate,
        y: Coordinate,
        z: Coordinate,
        world: Name64,
        yaw: v.optional(Coordinate),
        at: Count,
    }),
    v.object({ type: v.literal('watchers'), count: Count }),
    v.object({ type: v.literal('error'), code: v.picklist(SYNC_ERROR_CODES), id: v.optional(Count) }),
    v.object({ type: v.literal('revoked') }),
    v.object({ type: v.literal('pong') }),
]);

export type ServerMessage = v.InferOutput<typeof ServerMessageSchema>;

/** Body of `POST /accounts` and `POST /pairing/claim` (with `code`): the new device */
export const DeviceRegistrationSchema = v.object({
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_DEVICE_NAME_CHARS)),
    kind: v.picklist(DEVICE_KINDS),
    code: v.optional(v.pipe(v.string(), v.maxLength(20))),
});

/** Answer of `POST /accounts` and `POST /pairing/claim` */
export const DeviceCredentialsSchema = v.object({ token: v.pipe(v.string(), v.maxLength(100)), deviceId: DeviceId });

export type DeviceCredentials = v.InferOutput<typeof DeviceCredentialsSchema>;

/** Answer of `POST /pairing` */
export const PairingCodeSchema = v.object({ code: v.string(), expiresAt: Count });

/** A device of the account */
const DeviceSchema = v.object({
    id: DeviceId,
    name: v.string(),
    kind: v.picklist(DEVICE_KINDS),
    created: Count,
    seen: Count,
});

export type SyncDevice = v.InferOutput<typeof DeviceSchema>;

/** Answer of `GET /devices`: the devices, and which one asked */
export const DeviceListSchema = v.object({ devices: v.array(DeviceSchema), self: DeviceId });

// ============================================================================
// Shops the game mod reports (`POST /shops`)
// ============================================================================

/** Worlds of a reported shop */
const WORLD_IDS = ['overworld', 'the_nether', 'the_end'] as const;

/** Farthest block from 0 in x and z (the world border) */
const WORLD_BORDER = 30_000_000;

/** Most enchantments on one item of a reported trade */
const MAX_ITEM_ENCHANTMENTS = 16;

const BlockXZ = v.pipe(Integer, v.minValue(-WORLD_BORDER), v.maxValue(WORLD_BORDER));

/** An item of a reported trade, written as the shop feed writes items */
const ShopItemSchema = v.object({
    /** Item id in capitals without namespace: `PAPER`, `DIAMOND_BLOCK` */
    type: v.pipe(v.string(), v.regex(/^[A-Z0-9_]{1,64}$/u)),
    /** Custom name as plain text; empty for none */
    name: v.optional(Name128, ''),
    lore: v.optional(v.pipe(v.array(v.pipe(v.string(), v.maxLength(256))), v.maxLength(16))),
    /** Enchantment id to level: `{ "minecraft:efficiency": 1 }` */
    enchant: v.optional(v.pipe(
        v.record(v.pipe(v.string(), v.maxLength(64), v.regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/u)), v.pipe(Integer, v.minValue(1), v.maxValue(255))),
        v.check(enchant => Object.keys(enchant).length <= MAX_ITEM_ENCHANTMENTS),
    )),
    amount: v.pipe(Integer, v.minValue(1), v.maxValue(999)),
});

/** One trade of a reported shop: what you hand over (1–2 items) and what you get */
const ShopTradeSchema = v.object({
    costs: v.pipe(v.array(ShopItemSchema), v.minLength(1), v.maxLength(2)),
    result: ShopItemSchema,
});

/** Body of `POST /shops`: a server shop the game mod saw, with every trade its window offered */
export const ReportedShopSchema = v.object({
    /** The shopkeeper's name tag */
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(64)),
    x: BlockXZ,
    y: v.pipe(Integer, v.minValue(-64), v.maxValue(320)),
    z: BlockXZ,
    world: v.picklist(WORLD_IDS),
    trades: v.pipe(v.array(ShopTradeSchema), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_SHOP_TRADES)),
});

export type ReportedShop = v.InferOutput<typeof ReportedShopSchema>;
export type ReportedShopItem = v.InferOutput<typeof ShopItemSchema>;

// ============================================================================
// Map art pictures the game mod reports (`POST /map-art`, ADR-049)
// ============================================================================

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

const BlockY = v.pipe(Integer, v.minValue(-64), v.maxValue(320));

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

/** A picture's SHA-256, lowercase hex */
const PictureHash = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));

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
 * The text a piece is known by: its size and its frames in order. The SHA-256
 * of it (hex) is the piece's key, the same for whoever sends that layout
 * @param piece - Its size and frames
 * @param piece.width - Frames across
 * @param piece.height - Frames down
 * @param piece.cells - Its frames
 * @returns e.g. "2x1:ab…/0,-"
 */
export function mapArtPieceKeyText(piece: Readonly<{ width: number; height: number; cells: readonly (Readonly<{ hash: string; rotation: number }> | null | undefined)[] }>): string {
    const cells = piece.cells.map(cell => (cell ? `${cell.hash}/${String(cell.rotation)}` : '-'));
    return `${String(piece.width)}x${String(piece.height)}:${cells.join(',')}`;
}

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
    readonly world: (typeof WORLD_IDS)[number];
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
export function mapArtLink(report: MapArtReport): MapArtLink | undefined {
    const { x, y, z, world, item, part, parts } = report;
    if (x === undefined || y === undefined || z === undefined || world === undefined || item === undefined) { return undefined; }
    return { x, y, z, world, part, parts, type: item.type, name: item.name };
}

// ============================================================================
// Tokens and pairing codes
// ============================================================================

/** An account id: 128 random bits, base64url */
const ACCOUNT_ID: Readonly<RegExp> = /^[\w-]{22}$/u;

/** A device token: `<account id>.<secret>`, the secret 256 random bits, base64url */
const TOKEN: Readonly<RegExp> = /^(?<account>[\w-]{22})\.(?<secret>[\w-]{43})$/u;

/** Characters of a pairing code (Crockford base32: no I, L, O or U) */
export const PAIRING_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Whether a text is an account id
 * @param text - Text
 * @returns True for 22 base64url characters
 */
export function isAccountId(text: string): boolean {
    return ACCOUNT_ID.test(text);
}

/**
 * Split a device token
 * @param token - `<account id>.<secret>`
 * @returns Account id and secret, or undefined for a malformed token
 */
export function splitToken(token: string): { readonly accountId: string; readonly secret: string } | undefined {
    const groups = TOKEN.exec(token)?.groups;
    const accountId = groups?.['account'];
    const secret = groups?.['secret'];
    return accountId !== undefined && secret !== undefined ? { accountId, secret } : undefined;
}

/** A normalised pairing code: 8 characters of {@link PAIRING_ALPHABET} */
const PAIRING_CODE: Readonly<RegExp> = /^[0-9A-HJKMNP-TV-Z]{8}$/u;

/**
 * Read a pairing code as typed: case, spaces and dashes don't matter, and O, I and L read as 0, 1 and 1
 * @param input - Code as typed or from a link
 * @returns The code's 8 characters, or undefined when it can't be one
 */
export function normalizePairingCode(input: string): string | undefined {
    const code = input.toUpperCase().replaceAll(/[\s-]/gu, '').replaceAll('O', '0').replaceAll(/[IL]/gu, '1');
    return PAIRING_CODE.test(code) ? code : undefined;
}

/**
 * Show a pairing code in two groups of four
 * @param code - Normalised code
 * @returns e.g. `ABCD-EFGH`
 */
export function formatPairingCode(code: string): string {
    return `${code.slice(0, 4)}-${code.slice(4)}`;
}
