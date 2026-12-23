/**
 * Device sync between the stores and the server (ADR-045), without the
 * WebSocket itself: local changes go out through the engine, server messages
 * come in and the stores are brought in line with what the account holds.
 * The stores are reached through adapters, so this is tested with fakes.
 *
 * @module sync/sync-client
 */

import type { ClientMessage, DevicesChange, ServerMessage } from '../contracts/sync-messages.js';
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
    /** The account's devices changed (ADR-068): a device joined or was removed */
    readonly onDevices?: (change: DevicesChange) => void;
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

/** The client: the engine's messages out, the server's in, the stores in line */
class Client implements SyncClient {
    readonly #options: SyncClientOptions;
    readonly #engine: SyncEngine;
    readonly #adapters: ReadonlyMap<SyncCollection, SyncAdapter>;
    /** Ids of the messages sent on this connection */
    readonly #sent = new Set<number>();
    #online = false;
    /** Set while the client writes to a store, so the store's change is not taken for the user's */
    #applying = false;

    /**
     * Create the client
     * @param options - Engine, adapters, transport and callbacks
     */
    constructor(options: SyncClientOptions) {
        this.#options = options;
        this.#engine = options.engine;
        this.#adapters = new Map(options.adapters.map(adapter => [adapter.collection, adapter]));
    }

    localChanged(collection: SyncCollection): void {
        if (this.#applying) { return; }
        const local = this.#adapters.get(collection)?.read();
        if (!local) { return; }
        if (this.#engine.localChanged(collection, local).length === 0) { return; }
        this.#save();
        this.#flush();
    }

    apply(collection: SyncCollection): void {
        const adapter = this.#adapters.get(collection);
        if (!adapter || this.#engine.revision === undefined) { return; }
        const local = adapter.read();
        if (!local) { return; }
        // What the user changed since the last time first, so it is not overwritten
        this.#engine.localChanged(collection, local);
        const desired = this.#engine.desired(collection);
        if (!sameEntries(desired, local)) {
            this.#applying = true;
            try {
                adapter.write(desired);
            } finally {
                this.#applying = false;
            }
        }
        this.#engine.reconcile(collection, adapter.read() ?? desired);
        this.#save();
        this.#flush();
    }

    queue(ops: readonly SyncEntry[]): void {
        if (ops.length === 0) { return; }
        this.#engine.queue(ops);
        this.#save();
        this.#flush();
    }

    receive(message: ServerMessage): void {
        switch (message.type) {
            case 'welcome': {
                this.#welcome(message);
                return;
            }
            case 'changes': {
                this.#changes(message);
                return;
            }
            case 'ack':
            case 'error': {
                this.#engine.receive(message);
                if (message.type === 'error' && message.id !== undefined) { this.#options.onRefused?.(message.code); }
                this.#save();
                return;
            }
            case 'presence': {
                this.#options.onPresence?.(message);
                return;
            }
            case 'devices': {
                this.#options.onDevices?.(message);
                return;
            }
            default: { return; }
        }
    }

    disconnected(): void {
        this.#online = false;
        this.#sent.clear();
    }

    isOnline(): boolean {
        return this.#online;
    }

    isApplying(): boolean {
        return this.#applying;
    }

    #save(): void {
        this.#options.save(this.#engine.snapshot());
        this.#options.onChange?.();
    }

    #flush(): void {
        if (!this.#online) { return; }
        for (const message of this.#engine.pending()) {
            if (this.#sent.has(message.id)) { continue; }
            if (!this.#options.send({ type: 'ops', id: message.id, ops: [...message.ops] })) { return; }
            this.#sent.add(message.id);
        }
    }

    #changes(message: Extract<ServerMessage, { type: 'changes' }>): void {
        const changed = this.#engine.receive(message);
        for (const collection of changed) { this.apply(collection); }
        this.#options.onReceived?.([...changed]);
        this.#save();
    }

    #welcome(message: Extract<ServerMessage, { type: 'welcome' }>): void {
        this.#engine.receive(message);
        this.#online = true;
        this.#sent.clear();
        this.#save();
        // Every store: after a full snapshot, a join, or offline edits
        for (const collection of this.#adapters.keys()) { this.apply(collection); }
        this.#options.onReceived?.(SYNC_COLLECTIONS);
        this.#options.onWelcome?.();
        this.#flush();
    }
}

/**
 * Create the client
 * @param options - Engine, adapters, transport and callbacks
 * @returns Client
 */
export function createSyncClient(options: SyncClientOptions): SyncClient {
    return new Client(options);
}
