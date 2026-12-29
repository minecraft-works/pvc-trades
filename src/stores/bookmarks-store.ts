/**
 * Personal Bookmarks Store
 *
 * Persists personal bookmarks to localStorage and notifies subscribers on
 * changes so the header badge, Bookmarks dialog, Map layer and Device Sync
 * stay in lockstep.
 *
 * @module stores/bookmarks-store
 */

import {
    type BookmarkInput,
    type BookmarkItem,
    type BookmarkLinked,
    colorForCoords,
    createBookmarkId,
    linkBookmarks,
    linkedWorldFor,
    normalizeBookmarkColor,
    unlinkBookmark,
} from '../bookmarks/bookmark-item.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { WorldId } from '../contracts/primitives.js';
import * as g from '../guards.js';

const WORLD_SET: ReadonlySet<string> = new Set<WorldId>(['overworld', 'the_nether', 'the_end']);
const WORLD_BORDER = 30_000_000;
const MIN_Y = -64;
const MAX_Y = 320;
const MAX_LABEL = 80;

const isWorldId = (input: unknown): WorldId | undefined => (typeof input === 'string' && WORLD_SET.has(input) ? (input as WorldId) : undefined);

/** Guard for an optional linked coordinate */
const BookmarkLinkedGuard = g.looseObject({
    x: g.number,
    y: g.number,
    z: g.number,
    world: g.nonEmptyString,
});

/** Guard for one persisted bookmark entry */
const BookmarkItemGuard = g.looseObject({
    id: g.nonEmptyString,
    x: g.number,
    y: g.number,
    z: g.number,
    world: g.nonEmptyString,
    label: g.optional(g.string),
    color: g.nonEmptyString,
    addedAt: g.positiveInteger,
    disabled: g.optional(g.boolean),
    linked: g.optional(BookmarkLinkedGuard),
});

/**
 * Validate an optional linked coordinate against the bookmark's primary world
 * @param raw - Candidate linked object
 * @param primaryWorld - Primary dimension id
 * @returns Clean linked coordinate, or undefined when absent/invalid
 */
function toValidLinked(raw: unknown, primaryWorld: WorldId): BookmarkLinked | undefined {
    const expectedWorld = linkedWorldFor(primaryWorld);
    if (!expectedWorld) { return undefined; }
    const parsed = g.validate(BookmarkLinkedGuard, raw);
    if (parsed?.world !== expectedWorld) { return undefined; }
    const x = Math.round(parsed.x);
    const y = Math.round(parsed.y);
    const z = Math.round(parsed.z);
    return isValidBlockCoords(x, y, z) ? { x, y, z, world: expectedWorld } : undefined;
}

/**
 * Whether integer block coordinates lie within Minecraft's world bounds
 * @param x - Block X
 * @param y - Block Y
 * @param z - Block Z
 * @returns True if in bounds
 */
function isValidBlockCoords(x: number, y: number, z: number): boolean {
    return Number.isSafeInteger(x) && Math.abs(x) <= WORLD_BORDER
        && Number.isSafeInteger(z) && Math.abs(z) <= WORLD_BORDER
        && Number.isSafeInteger(y) && y >= MIN_Y && y <= MAX_Y;
}

/**
 * Clamp and validate a raw storage object into a clean {@link BookmarkItem}
 * @param raw - Parsed object from storage
 * @returns Validated bookmark, or undefined if invalid
 */
function toValidBookmark(raw: unknown): BookmarkItem | undefined {
    const item = g.validate(BookmarkItemGuard, raw);
    if (!item) { return undefined; }
    const world = isWorldId(item.world);
    const color = normalizeBookmarkColor(item.color);
    const x = Math.round(item.x);
    const y = Math.round(item.y);
    const z = Math.round(item.z);
    if (!world || color === undefined || !isValidBlockCoords(x, y, z)) { return undefined; }
    const trimmed = item.label?.trim().slice(0, MAX_LABEL);
    const linked = toValidLinked(item.linked, world);
    return {
        id: item.id, x, y, z, world, color, addedAt: item.addedAt,
        ...(trimmed !== undefined && trimmed.length > 0 && { label: trimmed }),
        ...(item.disabled === true && { disabled: true }),
        ...(linked !== undefined && { linked }),
    };
}

const roundOr = (value: number | undefined, fallback: number): number => (value === undefined ? fallback : Math.round(value));

/**
 * Apply partial changes onto an existing bookmark
 * @param existing - Current bookmark
 * @param changes - Fields to update
 * @returns Updated bookmark
 */
function mergeBookmarkChanges(existing: BookmarkItem, changes: Partial<Omit<BookmarkItem, 'id' | 'addedAt'>>): BookmarkItem {
    const nextWorld = changes.world ?? existing.world;
    const nextLabel = 'label' in changes ? changes.label?.trim().slice(0, MAX_LABEL) : existing.label;
    const nextColor = changes.color === undefined ? existing.color : (normalizeBookmarkColor(changes.color) ?? existing.color);
    const nextDisabled = 'disabled' in changes ? changes.disabled === true : existing.disabled === true;
    const rawLinked = 'linked' in changes ? changes.linked : existing.linked;
    const nextLinked = toValidLinked(rawLinked, nextWorld);
    return {
        id: existing.id,
        x: roundOr(changes.x, existing.x),
        y: roundOr(changes.y, existing.y),
        z: roundOr(changes.z, existing.z),
        world: nextWorld,
        color: nextColor,
        addedAt: existing.addedAt,
        ...(nextLabel !== undefined && nextLabel.length > 0 && { label: nextLabel }),
        ...(nextDisabled && { disabled: true }),
        ...(nextLinked !== undefined && { linked: nextLinked }),
    };
}

/**
 * Centralized store for personal bookmarks.
 */
export class BookmarksStore {
    private _items = new Map<string, BookmarkItem>();
    private _onChangeCallbacks: (() => void)[] = [];
    private _loaded = false;

    /**
     * All bookmarks, newest first
     * @returns Copy of all bookmarks sorted by `addedAt` descending
     */
    getAll(): BookmarkItem[] {
        return [...this._items.values()].toSorted((a, b) => b.addedAt - a.addedAt);
    }

    /**
     * Only enabled bookmarks (shown on the map and in-game)
     * @returns Enabled bookmarks, newest first
     */
    getEnabled(): BookmarkItem[] {
        return this.getAll().filter(item => item.disabled !== true);
    }

    /**
     * Look up a bookmark by id
     * @param id - Bookmark id
     * @returns Matching bookmark, or undefined
     */
    get(id: string): BookmarkItem | undefined {
        return this._items.get(id);
    }

    /**
     * Add a new bookmark with a distinctive emissive colour if none is supplied
     * @param input - Coordinates, world, optional label, colour and disabled flag
     * @returns The created bookmark
     */
    add(input: BookmarkInput): BookmarkItem {
        let id = createBookmarkId();
        while (this._items.has(id)) { id = createBookmarkId(); }
        const x = Math.round(input.x);
        const y = Math.round(input.y);
        const z = Math.round(input.z);
        const requestedColor = input.color === undefined ? undefined : normalizeBookmarkColor(input.color);
        const color = requestedColor ?? colorForCoords(x, z, input.world);
        const trimmed = input.label?.trim().slice(0, MAX_LABEL);
        const linked = toValidLinked(input.linked, input.world);
        const item: BookmarkItem = {
            id,
            x,
            y,
            z,
            world: input.world,
            color,
            addedAt: Date.now(),
            ...(trimmed !== undefined && trimmed.length > 0 && { label: trimmed }),
            ...(input.disabled === true && { disabled: true }),
            ...(linked !== undefined && { linked }),
        };
        this._items.set(id, item);
        this._save();
        this._notifyChange();
        return item;
    }

    /**
     * Restore a previously deleted bookmark (e.g. from an undo toast)
     * @param item - Bookmark to restore
     */
    restore(item: BookmarkItem): void {
        this._items.set(item.id, item);
        this._save();
        this._notifyChange();
    }

    /**
     * Update an existing bookmark
     * @param id - Bookmark id
     * @param changes - Fields to update
     * @returns Updated bookmark, or undefined if not found
     */
    update(id: string, changes: Partial<Omit<BookmarkItem, 'id' | 'addedAt'>>): BookmarkItem | undefined {
        const existing = this._items.get(id);
        if (!existing) { return undefined; }
        const updated = mergeBookmarkChanges(existing, changes);
        this._items.set(id, updated);
        this._save();
        this._notifyChange();
        return updated;
    }

    /**
     * Link an existing Overworld bookmark and Nether bookmark into one combined
     * bookmark (keeps the Overworld colour and merges labels)
     * @param firstId - First bookmark id
     * @param secondId - Second bookmark id
     * @returns Merged bookmark, or undefined if the pair cannot be linked
     */
    link(firstId: string, secondId: string): BookmarkItem | undefined {
        const first = this._items.get(firstId);
        const second = this._items.get(secondId);
        if (!first || !second) { return undefined; }
        const result = linkBookmarks(first, second);
        if (!result) { return undefined; }
        this._items.delete(result.removedId);
        this._items.set(result.merged.id, result.merged);
        this._save();
        this._notifyChange();
        return result.merged;
    }

    /**
     * Break a bookmark's Overworld/Nether link back into two separate bookmarks
     * @param id - Linked bookmark id
     * @returns The primary and detached bookmarks, or undefined if not linked
     */
    unlink(id: string): { readonly primary: BookmarkItem; readonly detached: BookmarkItem } | undefined {
        const existing = this._items.get(id);
        if (!existing) { return undefined; }
        let newId = createBookmarkId();
        while (this._items.has(newId)) { newId = createBookmarkId(); }
        const result = unlinkBookmark(existing, newId);
        if (!result) { return undefined; }
        this._items.set(result.primary.id, result.primary);
        this._items.set(result.detached.id, result.detached);
        this._save();
        this._notifyChange();
        return result;
    }

    /**
     * Remove a bookmark by id
     * @param id - Bookmark id
     * @returns Removed bookmark, or undefined if not present
     */
    remove(id: string): BookmarkItem | undefined {
        const existing = this._items.get(id);
        if (!existing) { return undefined; }
        this._items.delete(id);
        this._save();
        this._notifyChange();
        return existing;
    }

    /**
     * Replace all bookmarks (used by Device Sync)
     * @param items - Replacement bookmarks
     */
    replaceAll(items: readonly BookmarkItem[]): void {
        this._items.clear();
        for (const item of items) {
            const valid = toValidBookmark(item);
            if (valid) { this._items.set(valid.id, valid); }
        }
        this._save();
        this._notifyChange();
    }

    /**
     * Load bookmarks from localStorage once (subsequent calls are no-ops)
     */
    ensureLoaded(): void {
        if (this._loaded) { return; }
        this.load();
    }

    /**
     * Load bookmarks from localStorage
     */
    load(): void {
        this._loaded = true;
        try {
            this._loadFromStorage();
        } catch {
            // Invalid data - keep existing state
        }
        this._notifyChange();
    }

    private _loadFromStorage(): void {
        const stored = localStorage.getItem(STORAGE_KEYS.BOOKMARKS);
        if (stored === null) { return; }
        const parsed: unknown = JSON.parse(stored);
        if (!Array.isArray(parsed)) { return; }
        this._items.clear();
        for (const entry of parsed) {
            const valid = toValidBookmark(entry);
            if (valid) { this._items.set(valid.id, valid); }
        }
    }

    private _save(): void {
        try {
            localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify([...this._items.values()]));
        } catch {
            // Storage full or unavailable - ignore
        }
    }

    /**
     * Subscribe to bookmark changes
     * @param callback - Invoked whenever bookmarks change
     * @returns Unsubscribe function
     */
    onChange(callback: () => void): () => void {
        this._onChangeCallbacks.push(callback);
        return () => {
            const index = this._onChangeCallbacks.indexOf(callback);
            if (index !== -1) { this._onChangeCallbacks.splice(index, 1); }
        };
    }

    private _notifyChange(): void {
        for (const callback of this._onChangeCallbacks) {
            callback();
        }
    }

    /**
     * Reset store for unit tests
     * @internal
     */
    _reset(): void {
        this._items.clear();
        this._onChangeCallbacks = [];
    }
}

/** Singleton personal bookmarks store */
export const bookmarksStore = new BookmarksStore();

globalThis.__bookmarksStore = bookmarksStore;
