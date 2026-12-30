/**
 * The numbers the website, the Workers and the game mod must agree on
 * (ADR-051): the sync protocol's limits, the Workers' rate limits and how
 * fast a client may send map art. docs/contracts/constants.json is made from
 * them (`npm run contracts:generate`), and the mod reads that file.
 *
 * @module contracts/limits
 */

/** Limits of the sync protocol; the Worker enforces them, clients stay within them */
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
    /** Minimum interval between relayed `presence` messages per socket (four a second; faster ones are coalesced to the latest) */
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
    /** Most photos one `POST /map-art/stacks` stacks or sets apart: the picked ones, each with its copies */
    MAX_STACK_PHOTOS: 128,
    /** Largest body of `POST /map-art/stacks`: its photos' hashes */
    MAX_STACK_BYTES: 10_240,
    /** Most places in one `POST /map-art/seen` */
    MAX_SEEN_PLACES: 32,
    /** Most places a picture or larger picture keeps; the newest stay */
    MAX_PLACES_PER_PICTURE: 10,
    /** A place this close (blocks, on each axis, same world) to one already known is that place */
    PLACE_NEAR_BLOCKS: 8,
    /** Most items in one `POST /collectables` */
    MAX_COLLECTABLES_PER_REPORT: 10,
    /** Largest body of `POST /collectables`: ten items with their full lore */
    MAX_COLLECTABLES_BYTES: 49_152,
    /** Most lore lines of a collectable, and the longest line (with its `§` codes) */
    MAX_LORE_LINES: 16,
    MAX_LORE_LINE_CHARS: 256,
    /** Most custom potion effects of a collectable (e.g. a vote potion) */
    MAX_EFFECTS: 16,
    /** Most places a collectable keeps; the newest stay */
    MAX_PLACES_PER_COLLECTABLE: 10,
    /** Most collectables `GET /collectables` lists: the newest seen */
    MAX_COLLECTABLES: 5000,
    /** Longest label of a personal bookmark */
    MAX_BOOKMARK_LABEL_CHARS: 80,
} as const;

/** Within this distance (blocks), a bookmark appears at its projected 3D position in-game; beyond it, on the top bar */
export const BOOKMARK_NEAR_DISTANCE = 128;

/**
 * How a player moves, as `presence` says it (`travel`), first match: flying
 * with an elytra, in a boat, in a minecart, on a horse-like mount, on any
 * other mount (`ride`), swimming, else walking. A reader treats a value it
 * doesn't know as no value, so a newer mod can add one
 */
export const PRESENCE_TRAVEL_MODES = ['walk', 'swim', 'elytra', 'boat', 'minecart', 'horse', 'ride'] as const;

/** A way of travelling of {@link PRESENCE_TRAVEL_MODES} */
export type PresenceTravel = (typeof PRESENCE_TRAVEL_MODES)[number];

/**
 * The sync Worker's rate limits: requests per period, per IP address (and per
 * account for reports). They are the `[[ratelimits]]` of workers/sync/wrangler.toml,
 * which a unit test compares with these
 */
export const RATE_LIMITS = {
    /** `RATE_LIMITER`: new accounts and pairing code claims per network (an IPv4 address or an IPv6 /64), and shop reports per account and network */
    ACCOUNTS: { binding: 'RATE_LIMITER', limit: 10, periodSeconds: 60 },
    /** `MAP_ART_LIMITER`: every `POST /map-art…` and `POST /collectables` request, per account and per network */
    MAP_ART: { binding: 'MAP_ART_LIMITER', limit: 30, periodSeconds: 60 },
} as const;

/** How the game mod paces its map art requests, so it stays within {@link RATE_LIMITS}.MAP_ART */
export const MAP_ART_PACING = {
    /** At least this long between two map art requests (24 a minute) */
    REQUEST_GAP_MS: 2500,
    /** After a 429, wait this long before the next one */
    RATE_LIMITED_WAIT_MS: 60_000,
} as const;
