/**
 * Device sync's WebSocket messages, version 1 (ADR-045, docs/sync-protocol.md
 * "WebSocket"). A contract (ADR-051), shared by the web client (src/sync) and
 * the sync Worker, and checked against the examples in
 * docs/sync-protocol/examples, which the game mod's repository uses too.
 * Only lazy code imports it (ADR-021).
 *
 * Compatibility promise: a server keeps accepting version 1 clients; a change
 * that breaks them gets a new `v` in `hello`. Unknown fields are dropped and
 * unknown message types are ignored (a client) or refused as `invalid` (the
 * server). A client ignores entries of a collection it doesn't know; the
 * server refuses `ops` with one as `invalid`.
 *
 * @module contracts/sync-messages
 */

import * as v from 'valibot';

import { PRESENCE_TRAVEL_MODES, type PresenceTravel, SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Coordinate, Count, Name64 } from './primitives.js';
import { EntrySchema, knownEntries, ReceivedEntrySchema, type SyncEntry } from './sync-values.js';

/** Version a client sends in `hello` */
export const SYNC_PROTOCOL_VERSION = 1;

const Revision = Count;

/** A device's id */
export const DeviceId = v.pipe(v.string(), v.regex(/^[\w-]{1,32}$/u));

const PlayerName = v.pipe(v.string(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_PLAYER_CHARS));

/** Fastest horizontal speed `presence` carries, in blocks a second */
const MAX_PRESENCE_SPEED = 200;

/**
 * Where the player is in `presence`, how they move and the shop place they
 * look at. `travel` is any short word, so a newer mod's way of travelling
 * passes the server: a reader that doesn't know it treats it as absent
 * ({@link knownTravel})
 */
const PRESENCE_POSITION = {
    player: PlayerName,
    x: Coordinate,
    y: Coordinate,
    z: Coordinate,
    world: Name64,
    yaw: v.optional(Coordinate),
    travel: v.optional(v.pipe(v.string(), v.regex(/^[a-z_]{1,32}$/u))),
    speed: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(MAX_PRESENCE_SPEED))),
    look: v.optional(v.object({ x: BlockXZ, y: BlockY, z: BlockXZ, world: Name64 })),
} as const;

/** The player left the trade server (or closed the game): no position, the page falls back to the map server at once */
const PRESENCE_GONE = { player: PlayerName, gone: v.literal(true) } as const;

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
    // Before the position: a `gone` presence is read as one, whatever else it carries
    v.object({ type: v.literal('presence'), ...PRESENCE_GONE }),
    v.object({ type: v.literal('presence'), ...PRESENCE_POSITION }),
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
        entries: v.array(ReceivedEntrySchema),
        /** Ids of this device's last `ops` messages that were applied (up to 100): drop them from what is waiting */
        applied: v.pipe(v.array(Count), v.maxLength(100)),
        watchers: Count,
    }),
    v.object({ type: v.literal('changes'), rev: Revision, by: DeviceId, entries: v.array(ReceivedEntrySchema) }),
    v.object({ type: v.literal('ack'), id: Count, rev: Revision }),
    v.object({ type: v.literal('presence'), deviceId: DeviceId, ...PRESENCE_GONE, at: Count }),
    v.object({ type: v.literal('presence'), deviceId: DeviceId, ...PRESENCE_POSITION, at: Count }),
    v.object({ type: v.literal('watchers'), count: Count }),
    /**
     * The account's devices changed (ADR-068): `joined` paired with a code
     * (so the account's one code is used up), `removed` was removed. Either
     * may be missing (a newer server's reason): ask `GET /devices` again
     */
    v.object({ type: v.literal('devices'), joined: v.optional(DeviceId), removed: v.optional(DeviceId) }),
    v.object({ type: v.literal('error'), code: v.picklist(SYNC_ERROR_CODES), id: v.optional(Count) }),
    v.object({ type: v.literal('revoked') }),
    v.object({ type: v.literal('pong') }),
]);

/** A message as the server sends it: entries of any collection, a newer server's too */
type ReceivedServerMessage = v.InferOutput<typeof ServerMessageSchema>;

/** A message with only the entries of the collections this version knows */
type WithKnownEntries<M> = M extends { readonly entries: unknown } ? Omit<M, 'entries'> & { readonly entries: readonly SyncEntry[] } : M;

/** A message from the server, as a client of this version reads it (and the Worker writes it) */
export type ServerMessage = WithKnownEntries<ReceivedServerMessage>;

/** A `presence` from the server: another device's player, where they are, or that they are gone */
export type ServerPresence = Extract<ServerMessage, { type: 'presence' }>;

/** A `devices` from the server: the account's device list changed, and how if it says */
export type DevicesChange = Extract<ServerMessage, { type: 'devices' }>;

/**
 * A way of travelling `presence` names, if this version knows it
 * @param travel - The message's `travel`
 * @returns It when it is one of PRESENCE_TRAVEL_MODES, else undefined (unknown counts as absent)
 */
export function knownTravel(travel: string | undefined): PresenceTravel | undefined {
    return PRESENCE_TRAVEL_MODES.find(mode => mode === travel);
}

/**
 * A received message with the entries of collections this version doesn't know left out
 * @param message - Message as received
 * @returns The message as this version reads it
 */
function withKnownEntries(message: Readonly<ReceivedServerMessage>): Readonly<ServerMessage> {
    return 'entries' in message ? { ...message, entries: knownEntries(message.entries) } : message;
}

/**
 * Read a message from the server as a client does: one of an unknown type, or
 * that isn't valid, is ignored, fields it doesn't know are dropped, and so are
 * entries of a collection it doesn't know (the rest of the message counts)
 * @param data - The WebSocket message's data
 * @returns The message, or undefined to ignore it
 */
export function readServerMessage(data: unknown): Readonly<ServerMessage> | undefined {
    if (typeof data !== 'string') { return undefined; }
    try {
        const parsed = v.safeParse(ServerMessageSchema, JSON.parse(data));
        return parsed.success ? withKnownEntries(parsed.output) : undefined;
    } catch {
        return undefined;
    }
}
