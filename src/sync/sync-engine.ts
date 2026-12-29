/**
 * What a device knows of its account's data (ADR-045), as a state machine
 * without I/O:
 * - `known`: the server's entries as last heard of, and their revision;
 * - `baseline`: per collection, the store's entries when it last matched the
 *   account. A local change is the difference between the store and its
 *   baseline, so only what the user changed is sent: entries this device
 *   can't show (a trade it can't find) are never deleted by it;
 * - `pending`: changes not yet acknowledged, sent again after a reconnect
 *   (values are absolute, so sending twice does no harm).
 * The store should show `desired()`: the known entries with the pending
 * changes on top. All of it is saved to localStorage after each change.
 *
 * @module sync/sync-engine
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from '../contracts/limits.js';
import type { ServerMessage } from '../contracts/sync-messages.js';
import { isDeletion, SYNC_COLLECTIONS, type SyncCollection, type SyncEntry } from '../contracts/sync-values.js';
import { canonicalJson, type EntryMap } from './sync-entries.js';

/** An `ops` message waiting for its acknowledgement */
export interface PendingMessage {
    readonly id: number;
    readonly ops: readonly SyncEntry[];
}

/** Collection → key → canonical JSON of the value */
const CollectionsSchema = v.record(v.picklist(SYNC_COLLECTIONS), v.record(v.string(), v.string()));

/** What is saved to localStorage */
const SnapshotSchema = v.object({
    rev: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
    known: CollectionsSchema,
    baseline: CollectionsSchema,
    pending: v.array(v.object({
        id: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
        ops: v.array(v.object({ c: v.picklist(SYNC_COLLECTIONS), k: v.string(), v: v.optional(v.unknown()) })),
    })),
    /** Collections included in the last full snapshot: a newly added collection triggers one full snapshot */
    collections: v.optional(v.array(v.picklist(SYNC_COLLECTIONS))),
});

/** The engine's saved state */
export type SyncSnapshot = v.InferOutput<typeof SnapshotSchema>;

/**
 * A random message id (53 bits). Ids are unique, not counted: two tabs of one browser are one
 * device, and the server recognises a message sent again by its id
 * @returns Id
 */
function randomId(): number {
    const [high = 0, low = 0] = crypto.getRandomValues(new Uint32Array(2));
    return (high & 0x1F_FF_FF) * 0x1_00_00_00_00 + low;
}

/** Room left in a message for its envelope (`{"type":"ops","id":…,"ops":[…]}`) */
const ENVELOPE_BYTES = 64;

/**
 * Read a saved state
 * @param value - Parsed JSON from localStorage
 * @returns The state, or undefined when it is not one
 */
export function parseSnapshot(value: unknown): SyncSnapshot | undefined {
    const parsed = v.safeParse(SnapshotSchema, value);
    return parsed.success ? parsed.output : undefined;
}

/**
 * Entries as maps per collection
 * @param record - Collection → key → JSON
 * @returns Maps
 */
function toMaps(record: Readonly<Partial<Record<SyncCollection, Readonly<Record<string, string>>>>>): Map<SyncCollection, Map<string, string>> {
    const maps = new Map<SyncCollection, Map<string, string>>();
    for (const collection of SYNC_COLLECTIONS) {
        const entries = record[collection];
        if (entries) { maps.set(collection, new Map(Object.entries(entries))); }
    }
    return maps;
}

/**
 * Maps per collection as a plain record
 * @param maps - Maps
 * @returns Collection → key → JSON
 */
function toRecord(maps: ReadonlyMap<SyncCollection, ReadonlyMap<string, string>>): Partial<Record<SyncCollection, Record<string, string>>> {
    return Object.fromEntries([...maps].map(([collection, entries]) => [collection, Object.fromEntries(entries)]));
}

/**
 * Split operations into messages within the protocol's limits
 * @param ops - Operations
 * @returns Groups of at most {@link SYNC_LIMITS.MAX_OPS_PER_MESSAGE} operations and {@link SYNC_LIMITS.MAX_MESSAGE_BYTES} bytes
 */
function chunk(ops: readonly SyncEntry[]): SyncEntry[][] {
    const groups: SyncEntry[][] = [];
    let group: SyncEntry[] = [];
    let bytes = ENVELOPE_BYTES;
    for (const op of ops) {
        const size = new TextEncoder().encode(JSON.stringify(op)).byteLength + 1;
        if (group.length > 0 && (group.length >= SYNC_LIMITS.MAX_OPS_PER_MESSAGE || bytes + size > SYNC_LIMITS.MAX_MESSAGE_BYTES)) {
            groups.push(group);
            group = [];
            bytes = ENVELOPE_BYTES;
        }
        group.push(op);
        bytes += size;
    }
    if (group.length > 0) { groups.push(group); }
    return groups;
}

/** A device's view of its account's data */
export class SyncEngine {
    #rev: number | undefined;
    readonly #known: Map<SyncCollection, Map<string, string>>;
    readonly #baseline: Map<SyncCollection, Map<string, string>>;
    #pending: PendingMessage[];
    readonly #collections: Set<SyncCollection>;

    /**
     * Restore the engine from its saved state
     * @param snapshot - Saved state
     */
    constructor(snapshot: SyncSnapshot) {
        this.#rev = snapshot.rev;
        this.#known = toMaps(snapshot.known);
        this.#baseline = toMaps(snapshot.baseline);
        this.#pending = snapshot.pending.map(message => ({ id: message.id, ops: [...message.ops] }));
        this.#collections = new Set(snapshot.collections);
    }

    /**
     * A new engine
     * @param mode - `create`: this device's data starts the account, so every entry is a change to send;
     * `join`: the account's data replaces this device's, so nothing is sent before it is shown
     * @returns Engine
     */
    static start(mode: 'create' | 'join'): SyncEngine {
        const baseline = mode === 'create' ? Object.fromEntries(SYNC_COLLECTIONS.map(collection => [collection, {}])) : {};
        return new SyncEngine({ baseline, known: {}, pending: [], ...(mode === 'create' && { collections: [...SYNC_COLLECTIONS] }) });
    }

    /**
     * The revision this device has seen
     * @returns Revision, or undefined before the first `welcome`
     */
    get revision(): number | undefined {
        return this.#rev;
    }

    /**
     * The revision to send as `since` in `hello`: undefined when a new collection was added since the last full
     * snapshot so the server sends a full snapshot once and catches this device up on it
     * @returns Revision, or undefined to request a full snapshot
     */
    get sinceRevision(): number | undefined {
        return SYNC_COLLECTIONS.every(collection => this.#collections.has(collection)) ? this.#rev : undefined;
    }

    /**
     * Whether a collection's store matched the account at some point (only then are its changes sent)
     * @param collection - Collection
     * @returns True once reconciled
     */
    isReconciled(collection: SyncCollection): boolean {
        return this.#baseline.has(collection);
    }

    /**
     * Queue what changed in a store since its baseline, which becomes the store's entries
     * @param collection - Collection
     * @param local - The store's entries now
     * @returns The operations queued (none before the collection is reconciled)
     */
    localChanged(collection: SyncCollection, local: EntryMap): SyncEntry[] {
        const baseline = this.#baseline.get(collection);
        if (!baseline) { return []; }
        const next = new Map([...local].map(([key, value]) => [key, canonicalJson(value)]));
        const ops: SyncEntry[] = [];
        for (const [key, json] of next) {
            if (baseline.get(key) !== json) { ops.push({ c: collection, k: key, v: local.get(key) }); }
        }
        for (const key of baseline.keys()) {
            if (!next.has(key)) { ops.push({ c: collection, k: key }); }
        }
        this.#baseline.set(collection, next);
        this.queue(ops);
        return ops;
    }

    /**
     * The store now shows the account's data: its entries become the baseline
     * @param collection - Collection
     * @param local - The store's entries after showing `desired()`
     */
    reconcile(collection: SyncCollection, local: EntryMap): void {
        this.#baseline.set(collection, new Map([...local].map(([key, value]) => [key, canonicalJson(value)])));
    }

    /**
     * Queue operations to send
     * @param ops - Operations
     */
    queue(ops: readonly SyncEntry[]): void {
        for (const group of chunk(ops)) {
            this.#pending.push({ id: randomId(), ops: group });
        }
    }

    /**
     * What the store should show: the known entries with the pending changes on top
     * @param collection - Collection
     * @returns Key → value
     */
    desired(collection: SyncCollection): Map<string, unknown> {
        const entries = new Map([...(this.#known.get(collection) ?? [])].map(([key, json]) => [key, JSON.parse(json) as unknown]));
        for (const op of this.#pending.flatMap(message => message.ops)) {
            if (op.c !== collection) { continue; }
            if (isDeletion(op)) {
                entries.delete(op.k);
            } else {
                entries.set(op.k, op.v);
            }
        }
        return entries;
    }

    /**
     * The messages waiting for an acknowledgement, oldest first
     * @returns Messages
     */
    pending(): readonly PendingMessage[] {
        return this.#pending;
    }

    /**
     * Take in a message from the server
     * @param message - `welcome`, `changes` or `ack` (others change nothing here)
     * @returns The collections whose known entries changed
     */
    receive(message: ServerMessage): Set<SyncCollection> {
        switch (message.type) {
            case 'welcome': {
                const before = message.full ? new Set(this.#known.keys()) : new Set<SyncCollection>();
                if (message.full) {
                    this.#known.clear();
                    for (const collection of SYNC_COLLECTIONS) { this.#collections.add(collection); }
                }
                this.#rev = message.rev;
                // Applied before the connection dropped: sending them again could undo newer changes of other devices
                const applied = new Set(message.applied);
                this.#pending = this.#pending.filter(pending => !applied.has(pending.id));
                return new Set([...before, ...this.#apply(message.entries)]);
            }
            case 'changes': {
                this.#rev = message.rev;
                return this.#apply(message.entries);
            }
            case 'ack': {
                const index = this.#pending.findIndex(pending => pending.id === message.id);
                const acknowledged = this.#pending[index];
                if (acknowledged) {
                    this.#pending.splice(index, 1);
                    this.#apply(acknowledged.ops);
                }
                this.#rev = message.rev;
                return new Set();
            }
            case 'error': {
                // The server refused a message: drop it, or it would be sent again forever
                if (message.id !== undefined) { this.#pending = this.#pending.filter(pending => pending.id !== message.id); }
                return new Set();
            }
            default: { return new Set(); }
        }
    }

    /**
     * The state to save
     * @returns Snapshot
     */
    snapshot(): SyncSnapshot {
        return {
            ...(this.#rev !== undefined && { rev: this.#rev }),
            known: toRecord(this.#known),
            baseline: toRecord(this.#baseline),
            pending: this.#pending.map(message => ({ id: message.id, ops: [...message.ops] })),
            ...(this.#collections.size > 0 && { collections: [...this.#collections] }),
        };
    }

    /**
     * Apply entries to the known ones
     * @param entries - Entries; one without a value deletes
     * @returns The collections that changed
     */
    #apply(entries: readonly SyncEntry[]): Set<SyncCollection> {
        const changed = new Set<SyncCollection>();
        for (const entry of entries) {
            let known = this.#known.get(entry.c);
            if (!known) {
                known = new Map();
                this.#known.set(entry.c, known);
            }
            changed.add(entry.c);
            if (isDeletion(entry)) {
                known.delete(entry.k);
            } else {
                known.set(entry.k, canonicalJson(entry.v));
            }
        }
        return changed;
    }
}
