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

import { SYNC_LIMITS } from './limits.js';
import { Coordinate, Count, Name64 } from './primitives.js';
import { EntrySchema, knownEntries, ReceivedEntrySchema, type SyncEntry } from './sync-values.js';

/** Version a client sends in `hello` */
export const SYNC_PROTOCOL_VERSION = 1;

const Revision = Count;

/** A device's id */
export const DeviceId = v.pipe(v.string(), v.regex(/^[\w-]{1,32}$/u));

const PlayerName = v.pipe(v.string(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_PLAYER_CHARS));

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
        entries: v.array(ReceivedEntrySchema),
        /** Ids of this device's last `ops` messages that were applied (up to 100): drop them from what is waiting */
        applied: v.pipe(v.array(Count), v.maxLength(100)),
        watchers: Count,
    }),
    v.object({ type: v.literal('changes'), rev: Revision, by: DeviceId, entries: v.array(ReceivedEntrySchema) }),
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

/** A message as the server sends it: entries of any collection, a newer server's too */
type ReceivedServerMessage = v.InferOutput<typeof ServerMessageSchema>;

/** A message with only the entries of the collections this version knows */
type WithKnownEntries<M> = M extends { readonly entries: unknown } ? Omit<M, 'entries'> & { readonly entries: readonly SyncEntry[] } : M;

/** A message from the server, as a client of this version reads it (and the Worker writes it) */
export type ServerMessage = WithKnownEntries<ReceivedServerMessage>;

/**
 * A received message with the entries of collections this version doesn't know left out
 * @param message - Message as received
 * @returns The message as this version reads it
 */
function withKnownEntries(message: Readonly<ReceivedServerMessage>): Readonly<ServerMessage> {
    switch (message.type) {
        case 'welcome':
        case 'changes': { return { ...message, entries: knownEntries(message.entries) }; }
        default: { return message; }
    }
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
