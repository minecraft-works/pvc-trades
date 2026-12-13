/**
 * Device sync between the stores and the server (ADR-045), without the
 * WebSocket itself: local changes go out through the engine, server messages
 * come in and the stores are brought in line with what the account holds.
 * The stores are reached through adapters, so this is tested with fakes.
 *
 * @module sync/sync-client
 */

import type { ClientMessage, ServerMessage } from '../contracts/sync-messages.js';
import { SYNC_COLLECTIONS, type SyncCollection, type SyncEntry } from '../contracts/sync-values.js';
import type { SyncEngine, SyncSnapshot } from './sync-engine.js';
import { type EntryMap, sameEntries } from './sync-entries.js';

/** A store as one collection of entries */
export interface SyncAdapter {
    readonly collection: SyncCollection;
    /** The store's entries now; undefined while they can't be known yet (the cart before the shop data) */
    readonly read: () => EntryMap | undefined;
    /** Show entries in the store */
    readonly write: (entries: EntryMap) => void;
}

/** What the client needs */
export interface SyncClientOptions {
    readonly engine: SyncEngine;
    readonly adapters: readonly SyncAdapter[];
    /** Send a message; false when the socket is not open */
    readonly send: (message: ClientMessage) => boolean;
    /** Save the engine's state */
    readonly save: (snapshot: SyncSnapshot) => void;
    /** The server refused changes (`limit`: a collection is full; `invalid`) */
    readonly onRefused?: (code: string) => void;
    /** Another device's position */
    readonly onPresence?: (presence: Extract<ServerMessage, { type: 'presence' }>) => void;
    /** Something synced changed: the account's data, or what is waiting to be sent */
    readonly onChange?: () => void;
    /** The stores show the account's data after a (re)connection */
    readonly onWelcome?: () => void;
    /** The account's data of these collections came in (all of them after a welcome): for data no adapter shows (the route) */
    readonly onReceived?: (collections: readonly SyncCollection[]) => void;
}

/** Public API */
export interface SyncClient {
    /** A store changed: send what changed */
    readonly localChanged: (collection: SyncCollection) => void;
    /** Bring a store in line with the account (e.g. once the cart can be read) */
    readonly apply: (collection: SyncCollection) => void;
    /** Queue operations made outside the stores (the published route, removing entries no store shows) */
    readonly queue: (ops: readonly SyncEntry[]) => void;
    /** A message from the server */
    readonly receive: (message: ServerMessage) => void;
    /** The socket closed: what was sent but not acknowledged is sent again after the next welcome */
    readonly disconnected: () => void;
    /** Whether the server welcomed this connection */
    readonly isOnline: () => boolean;
    /** Whether the client is showing the account's data in a store (its change is not the user's) */
    readonly isApplying: () => boolean;
}

/**
 * Create the client
 * @param options - Engine, adapters, transport and callbacks
 * @returns Client
 */
export function createSyncClient(options: SyncClientOptions): SyncClient {
    const { engine } = options;
    const adapters = new Map(options.adapters.map(adapter => [adapter.collection, adapter]));
    const sent = new Set<number>();
    let online = false;
    /** Set while the client writes to a store, so the store's change is not taken for the user's */
    let applying = false;

    function save(): void {
        options.save(engine.snapshot());
        options.onChange?.();
    }

    function flush(): void {
        if (!online) { return; }
        for (const message of engine.pending()) {
            if (sent.has(message.id)) { continue; }
            if (!options.send({ type: 'ops', id: message.id, ops: [...message.ops] })) { return; }
            sent.add(message.id);
        }
    }

    function localChanged(collection: SyncCollection): void {
        if (applying) { return; }
        const local = adapters.get(collection)?.read();
        if (!local) { return; }
        if (engine.localChanged(collection, local).length === 0) { return; }
        save();
        flush();
    }

    function apply(collection: SyncCollection): void {
        const adapter = adapters.get(collection);
        if (!adapter || engine.revision === undefined) { return; }
        const local = adapter.read();
        if (!local) { return; }
        // What the user changed since the last time first, so it is not overwritten
        engine.localChanged(collection, local);
        const desired = engine.desired(collection);
        if (!sameEntries(desired, local)) {
            applying = true;
            try {
                adapter.write(desired);
            } finally {
                applying = false;
            }
        }
        engine.reconcile(collection, adapter.read() ?? desired);
        save();
        flush();
    }

    function welcome(message: Extract<ServerMessage, { type: 'welcome' }>): void {
        engine.receive(message);
        online = true;
        sent.clear();
        save();
        // Every store: after a full snapshot, a join, or offline edits
        for (const collection of adapters.keys()) { apply(collection); }
        options.onReceived?.(SYNC_COLLECTIONS);
        options.onWelcome?.();
        flush();
    }

    function receive(message: ServerMessage): void {
        switch (message.type) {
            case 'welcome': {
                welcome(message);
                return;
            }
            case 'changes': {
                const changed = engine.receive(message);
                for (const collection of changed) { apply(collection); }
                options.onReceived?.([...changed]);
                save();
                return;
            }
            case 'ack': {
                engine.receive(message);
                save();
                return;
            }
            case 'error': {
                engine.receive(message);
                if (message.id !== undefined) { options.onRefused?.(message.code); }
                save();
                return;
            }
            case 'presence': {
                options.onPresence?.(message);
                return;
            }
            default: { return; }
        }
    }

    return {
        localChanged,
        apply,
        receive,
        queue: (ops) => {
            if (ops.length === 0) { return; }
            engine.queue(ops);
            save();
            flush();
        },
        disconnected: () => {
            online = false;
            sent.clear();
        },
        isOnline: () => online,
        isApplying: () => applying,
    };
}
