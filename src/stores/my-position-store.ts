/**
 * Where "me" is, for the Nearby filter and the distance origin (ADR-043):
 * the player named for live navigation (`STORAGE_KEYS.NAV_PLAYER`, shared
 * with the Route tab's name field), their live position while a tracker
 * follows the player feed, and where they were last seen (kept across
 * visits). Loaded on demand with the rest of Nearby (app/nearby-runtime.ts).
 *
 * @module stores/my-position-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { isEndWorld, type KnownPosition, type MyPosition, type PositionStatus } from '../search/nearby.js';

const LastPositionSchema = v.object({
    name: v.string(),
    x: v.number(),
    z: v.number(),
    world: v.string(),
    at: v.number(),
});

/**
 * Read a localStorage key
 * @param key - Key
 * @returns Its value, or undefined when missing or storage is unavailable
 */
function readStorage(key: string): string | undefined {
    try {
        return localStorage.getItem(key) ?? undefined;
    } catch {
        return undefined;
    }
}

/**
 * Write a localStorage key, ignoring a full or unavailable storage
 * @param key - Key
 * @param value - Value
 */
function writeStorage(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Storage unavailable: the value lasts for this visit only
    }
}

/**
 * Parse the stored last position
 * @param stored - Stored JSON
 * @returns Player name and position, or undefined when invalid
 */
function parseLast(stored: string): { name: string; position: KnownPosition } | undefined {
    try {
        const parsed = v.safeParse(LastPositionSchema, JSON.parse(stored));
        if (!parsed.success) { return undefined; }
        const { name, x, z, world, at } = parsed.output;
        return { name, position: { x, z, world, at } };
    } catch {
        return undefined;
    }
}

/**
 * Holds what is known about the player's position and tells listeners when it changes.
 */
export class MyPositionStore {
    private status: PositionStatus = 'idle';
    private live: KnownPosition | undefined;
    /** The stored last position, parsed once per stored value */
    private lastCache: { readonly raw: string; readonly value: { name: string; position: KnownPosition } | undefined } | undefined;
    private readonly listeners = new Set<() => void>();
    /** The name as this store last saw it */
    private knownName = this.playerName;

    /**
     * The player name entered for live navigation
     * @returns Trimmed name; empty when none
     */
    get playerName(): string {
        return readStorage(STORAGE_KEYS.NAV_PLAYER)?.trim() ?? '';
    }

    /**
     * Everything known now
     * @returns Name, status, live and last position
     */
    get(): MyPosition {
        const name = this.playerName;
        return { name, status: this.status, live: this.status === 'online' ? this.live : undefined, last: this.readLast(name) };
    }

    /**
     * Change the player name (the Route tab's field and the Nearby menu share it)
     * @param name - New name, as typed
     */
    setPlayerName(name: string): void {
        writeStorage(STORAGE_KEYS.NAV_PLAYER, name);
        // The Route tab's field may have saved it already: what counts is whether this store saw it
        if (name.trim() === this.knownName) { return; }
        this.knownName = name.trim();
        this.status = this.status === 'idle' ? 'idle' : 'locating';
        this.live = undefined;
        this.notify();
    }

    /** A tracker started looking for the player */
    setLocating(): void {
        this.setStatus('locating', undefined);
    }

    /** The tracker stopped: the live position is no longer followed */
    setIdle(): void {
        this.setStatus('idle', undefined);
    }

    /**
     * The player is on the server here; also remembered as where they were
     * last seen. An End position is neither: it only says the player is in the End.
     * @param position - Live position
     */
    setOnline(position: KnownPosition): void {
        if (isEndWorld(position.world)) {
            this.setInEnd();
            return;
        }
        const name = this.playerName;
        if (name) { writeStorage(STORAGE_KEYS.MY_LAST_POSITION, JSON.stringify({ name, ...position })); }
        this.setStatus('online', position);
    }

    /** The player is in the End: their last overworld or Nether position stays the origin */
    setInEnd(): void {
        this.setStatus('in-end', undefined);
    }

    /** The player is not on the server */
    setOffline(): void {
        this.setStatus('offline', undefined);
    }

    /**
     * Register a callback for changes
     * @param callback - Called after every change
     * @returns Unsubscribe function
     */
    onChange(callback: () => void): () => void {
        this.listeners.add(callback);
        return () => { this.listeners.delete(callback); };
    }

    private setStatus(status: PositionStatus, live: KnownPosition | undefined): void {
        if (status === this.status && live === this.live) { return; }
        this.status = status;
        this.live = live;
        this.notify();
    }

    /**
     * Where the player was last seen, if it was this player
     * @param name - Current player name
     * @returns The position, or undefined
     */
    private readLast(name: string): KnownPosition | undefined {
        const stored = readStorage(STORAGE_KEYS.MY_LAST_POSITION);
        if (!name || stored === undefined) { return undefined; }
        if (this.lastCache?.raw !== stored) { this.lastCache = { raw: stored, value: parseLast(stored) }; }
        const last = this.lastCache.value;
        // Stored before End positions were left out
        if (!last || isEndWorld(last.position.world)) { return undefined; }
        return last.name.toLowerCase() === name.toLowerCase() ? last.position : undefined;
    }

    private notify(): void {
        for (const listener of this.listeners) { listener(); }
    }
}

/** The app's position of "me" */
export const myPositionStore = new MyPositionStore();
