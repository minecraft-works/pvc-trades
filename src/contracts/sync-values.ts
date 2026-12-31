/**
 * Device sync: the collections an account holds, their values and the
 * entries that carry them (ADR-045, docs/sync-protocol.md "Entries and
 * merging"). A contract (ADR-051), shared by the web client (src/sync) and
 * the sync Worker; only lazy code imports it (ADR-021).
 *
 * @module contracts/sync-values
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Coordinate, Count, Integer, Name64, Name128, WORLD_IDS } from './primitives.js';

/** The collections an account holds */
export const SYNC_COLLECTIONS = ['cart', 'route', 'progress', 'watchlist', 'hidden', 'prefs', 'bookmarks'] as const;

const SYNC_COLLECTION_SET: ReadonlySet<string> = new Set(SYNC_COLLECTIONS);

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
    bookmarks: 500,
};

/** The one key of the `route` collection */
export const ROUTE_KEY = 'plan';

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

/** Optional linked coordinate in the opposite dimension (Overworld ↔ Nether) */
const BookmarkLinkedSchema = v.object({
    x: BlockXZ,
    y: BlockY,
    z: BlockXZ,
    world: v.picklist(['overworld', 'the_nether']),
});

/** A personal bookmark, keyed by an opaque id: position, world, optional label, emissive hex colour, time added, optional disabled flag, and optional linked Overworld/Nether coordinate */
export const BookmarkValueSchema = v.object({
    x: BlockXZ,
    y: BlockY,
    z: BlockXZ,
    world: v.picklist(WORLD_IDS),
    label: v.optional(v.pipe(v.string(), v.maxLength(SYNC_LIMITS.MAX_BOOKMARK_LABEL_CHARS))),
    color: v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/u)),
    addedAt: v.pipe(Integer, v.minValue(1)),
    disabled: v.optional(v.boolean()),
    linked: v.optional(BookmarkLinkedSchema),
});

export type TradeSnapshot = v.InferOutput<typeof TradeSnapshotSchema>;
export type CartValue = v.InferOutput<typeof CartValueSchema>;
export type WatchlistValue = v.InferOutput<typeof WatchlistValueSchema>;
export type HiddenValue = v.InferOutput<typeof HiddenValueSchema>;
export type BookmarkValue = v.InferOutput<typeof BookmarkValueSchema>;

/**
 * The schema of an entry's value, or undefined for a key the collection doesn't have
 * @param collection - Collection
 * @param key - Entry key
 * @returns Value schema
 */
export function valueSchema(collection: SyncCollection, key: string): v.GenericSchema | undefined {
    switch (collection) {
        case 'cart': { return CartValueSchema; }
        case 'route': { return key === ROUTE_KEY ? RouteValueSchema : undefined; }
        case 'progress': { return ProgressValueSchema; }
        case 'watchlist': { return WatchlistValueSchema; }
        case 'hidden': { return HiddenValueSchema; }
        case 'bookmarks': { return BookmarkValueSchema; }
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

const EntryKey = v.pipe(v.string(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_KEY_CHARS));

/** An operation a device sends (or an entry): a value sets it, no value (or null) deletes it; only known collections */
export const EntrySchema = v.object({
    c: v.picklist(SYNC_COLLECTIONS),
    k: EntryKey,
    v: v.optional(v.unknown()),
});

/**
 * An entry the server sends (`welcome`, `changes`): its collection may be one a
 * newer server added, so any name is read and {@link knownEntries} drops it
 * (docs/sync-protocol.md "Compatibility")
 */
export const ReceivedEntrySchema = v.object({
    c: v.string(),
    k: v.string(),
    v: v.optional(v.unknown()),
});

/**
 * Whether a collection name is one this version knows
 * @param name - Collection name as received
 * @returns True for a {@link SyncCollection}
 */
export function isSyncCollection(name: string): name is SyncCollection {
    return SYNC_COLLECTION_SET.has(name);
}

/**
 * The entries of the collections this version knows, with a valid key: a
 * collection a newer server added is ignored, not an error
 * @param entries - Entries as received
 * @returns The known ones, in order
 */
export function knownEntries(entries: readonly v.InferOutput<typeof ReceivedEntrySchema>[]): readonly SyncEntry[] {
    return entries.filter((entry): entry is SyncEntry => isSyncCollection(entry.c) && v.is(EntryKey, entry.k));
}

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
